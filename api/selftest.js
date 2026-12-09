import { selftest, guard, send } from '../lib/sarvam.js';
export default async function handler(req, res) { if (!guard(req, res)) return; try { send(res, 200, await selftest()); } catch (e) { send(res, 500, { error: e.message }); } }
