import { badRequest } from '../utils/errors.js';

/** Hasil validasi (sudah dinormalkan) tersedia di req.valid.{body,query,params}. */
export const validate = (schemas) => (req, _res, next) => {
  req.valid ??= {};
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part] ?? {});
    if (!r.success) {
      const details = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(badRequest(details[0].message, 'VALIDATION_ERROR', details));
    }
    req.valid[part] = r.data;
  }
  next();
};
