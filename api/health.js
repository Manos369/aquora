import { health, send } from '../lib/sarvam.js';
export default function handler(req, res) { send(res, 200, health()); }
