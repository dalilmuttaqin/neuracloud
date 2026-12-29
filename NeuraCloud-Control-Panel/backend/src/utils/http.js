export const ok = (res, data = null, meta) => res.json({ success: true, data, ...(meta && { meta }) });
export const created = (res, data) => res.status(201).json({ success: true, data });
export const accepted = (res, data = null) => res.status(202).json({ success: true, data });
export const clientIp = (req) => (req.ip || '').replace(/^::ffff:/, '').slice(0, 45);
