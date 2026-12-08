import { getStore } from "@netlify/blobs";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const isoDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export default async (req) => {
  try {
    const team = process.env.TEAM_PASSWORD;
    const admin = process.env.ADMIN_PASSWORD;
    const sourceCode = process.env.SOURCE_CODE_PASSWORD;
    if (!team || !admin) return json({ error: "Passwords are not set up yet. Add TEAM_PASSWORD and ADMIN_PASSWORD in Netlify." }, 500);

    const pass = req.headers.get("x-pass") || "";
    const isAdmin = pass === admin;
    if (pass !== team && !isAdmin) return json({ error: "Wrong password" }, 401);

    const url = new URL(req.url);
    const store = getStore({ name: "notes", consistency: "strong" });

    if (req.method === "GET" && url.searchParams.has("check")) return json({ ok: true, admin: isAdmin });

    // The concealed dashboard requires both the normal Admin password and the separate source password.
    if (req.method === "GET" && url.searchParams.has("dashboard")) {
      if (!isAdmin) return json({ error: "Admin access required" }, 403);
      if (!sourceCode) return json({ error: "Set SOURCE_CODE_PASSWORD in Netlify environment variables." }, 500);
      if ((req.headers.get("x-source-code-pass") || "") !== sourceCode) return json({ error: "Incorrect password" }, 401);
      const day = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
      if (!isoDay(day)) return json({ error: "Invalid date" }, 400);
      const { blobs } = await store.list();
      const all = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
      const dayNotes = all.filter((n) => n.workDate === day && n.deviceId);
      const firstSeen = new Map();
      for (const note of dayNotes) {
        const previous = firstSeen.get(note.deviceId);
        if (!previous || String(note.createdAt || "") < String(previous)) firstSeen.set(note.deviceId, note.createdAt || "");
      }
      const orderedDevices = [...firstSeen.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])) || a[0].localeCompare(b[0]));
      const users = orderedDevices.map(([deviceId], index) => {
        const entries = dayNotes.filter((n) => n.deviceId === deviceId).sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
        const totalSeconds = entries.reduce((sum, n) => sum + Math.max(0, Number(n.handlingSeconds) || 0), 0);
        const average = entries.length ? totalSeconds / entries.length : 0;
        return {
          user: `User ${index + 1}`,
          totalEntries: entries.length,
          totalSeconds,
          ahtSeconds: average,
          mhtSeconds: average,
          entries: entries.map((n) => ({ id: n.id, title: n.title || "", text: n.text || "", createdAt: n.createdAt || "", handlingSeconds: Math.max(0, Number(n.handlingSeconds) || 0) })),
        };
      });
      const unknownEntries = all.filter((n) => n.workDate === day && !n.deviceId).length;
      return json({ date: day, users, unknownEntries });
    }

    if (req.method === "GET") {
      const { blobs } = await store.list();
      const notes = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
      const clean = notes.filter(Boolean).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const safeNotes = isAdmin ? clean : clean.map(({ id, title, text, createdAt }) => ({ id, title, text, createdAt }));
      return json({ notes: safeNotes, admin: isAdmin });
    }

    if (req.method === "POST") {
      let body;
      try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
      const title = String(body.title || "").trim().slice(0, 120);
      const text = String(body.text || "").trim().slice(0, 5000);
      if (!text) return json({ error: "Note text is required" }, 400);
      const deviceId = String(body.deviceId || "").trim();
      if (!/^[a-f0-9-]{20,80}$/i.test(deviceId)) return json({ error: "Invalid browser identifier" }, 400);
      const workDate = String(body.workDate || "");
      if (!isoDay(workDate)) return json({ error: "Invalid work date" }, 400);
      const handlingSeconds = Math.min(86400, Math.max(0, Number(body.handlingSeconds) || 0));
      const note = { id: makeId(), title, text, createdAt: new Date().toISOString(), deviceId, workDate, handlingSeconds };
      await store.setJSON(note.id, note);
      return json({ note: isAdmin ? note : { id: note.id, title, text, createdAt: note.createdAt } }, 201);
    }

    if (req.method === "PUT") {
      if (!isAdmin) return json({ error: "Only the admin can edit entries" }, 403);
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "Missing id" }, 400);
      let body;
      try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
      const existing = await store.get(id, { type: "json" });
      if (!existing) return json({ error: "Entry not found" }, 404);
      const title = String(body.title || "").trim().slice(0, 120);
      const text = String(body.text || "").trim().slice(0, 5000);
      if (!text) return json({ error: "Note text is required" }, 400);
      const updated = { ...existing, title, text, updatedAt: new Date().toISOString() };
      await store.setJSON(id, updated);
      return json({ note: updated });
    }

    if (req.method === "DELETE") {
      if (!isAdmin) return json({ error: "Only the admin can delete notes" }, 403);
      const one = url.searchParams.get("id");
      const many = url.searchParams.get("ids");
      const ids = one ? [one] : (many ? many.split(",").filter(Boolean) : []);
      if (!ids.length) return json({ error: "Missing id" }, 400);
      if (ids.length > 200) return json({ error: "A maximum of 200 entries can be deleted at once" }, 400);
      await Promise.all(ids.map((id) => store.delete(id)));
      return json({ ok: true, deleted: ids.length });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (error) {
    return json({ error: "Server error", detail: process.env.NODE_ENV === "development" ? String(error) : undefined }, 500);
  }
};

export const config = { path: "/api/notes" };
