// GET → Waze for Cities CIFS feed (JSON). Register this URL in Waze Partner Hub.
import { send } from '../lib/sarvam.js';
import { cifs } from '../lib/floods.js';
export default function handler(req, res) { res.setHeader('Access-Control-Allow-Origin', '*'); send(res, 200, cifs()); }
