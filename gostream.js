'use strict';
// Pilotage des mélangeurs OSEE GoStream (Duet, Duet 8 ISO, Deck) par le réseau.
// Protocole (celui du module Companion officiel « osee-gostream-series ») : TCP port 19010,
// paquets  EB A6 | 00 | longueur U16 LE | JSON UTF-8 | CRC16 Modbus U16 LE (calculé sur tout ce qui précède).
// JSON : { "id": "pvwIndex", "type": "set" | "get", "value": [ ... ] } ; le mélangeur répond et pousse ses
// changements avec le même format (type "pus").
const net = require('net');
const { EventEmitter } = require('events');

const PORT = 19010;
const H1 = 0xeb, H2 = 0xa6;

function crc16modbus(buf) {
  let crc = 0xffff;
  for (const b of buf) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}
function pack(obj) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  const p = Buffer.alloc(data.length + 7);
  p[0] = H1; p[1] = H2; p[2] = 0;
  p.writeUInt16LE(data.length + 2, 3);
  data.copy(p, 5);
  p.writeUInt16LE(crc16modbus(p.subarray(0, p.length - 2)), p.length - 2);
  return p;
}
// Découpe un flux TCP en messages JSON ; renvoie [messages, reste non complet]
function unpack(buf) {
  const out = [];
  let i = 0;
  for (;;) {
    while (i + 1 < buf.length && !(buf[i] === H1 && buf[i + 1] === H2)) i++;
    if (i + 5 > buf.length) break;
    const len = buf.readUInt16LE(i + 3);
    if (len < 2 || len > 60000) { i += 2; continue; }
    if (i + 5 + len > buf.length) break;
    const pkt = buf.subarray(i, i + 5 + len);
    const crc = pkt.readUInt16LE(pkt.length - 2);
    if (crc === crc16modbus(pkt.subarray(0, pkt.length - 2))) {
      try { out.push(JSON.parse(pkt.subarray(5, pkt.length - 2).toString('utf8'))); } catch {}
      i += 5 + len;
    } else i += 2;
  }
  return [out, buf.subarray(Math.min(i, buf.length))];
}

const MODELS = { 0: 'GoStream Deck', 1: 'GoStream Duet', 2: 'GoStream Deck', 3: 'GoStream Deck Plus', 10: 'GoStream Duet 8 ISO', 16: 'GoStream Duet 8 ISO' };
function sourceName(id, T = s => s) {
  if (id === 0) return T('Noir');
  if (id >= 1 && id <= 99) return T('Entrée ') + id;
  const fixed = { 1000: T('Mire de barres'), 2001: T('Couleur 1'), 2002: T('Couleur 2'), 3010: T('Lecteur média 1'), 3011: T('Lecteur média 1 (clé)'),
    3020: T('Lecteur média 2'), 3021: T('Lecteur média 2 (clé)'), 5001: T('Multi-source') };
  return fixed[id] || T('Source ') + id;
}

class GoStream extends EventEmitter {
  constructor() {
    super();
    this.sock = null; this.rest = Buffer.alloc(0); this.closed = false; this.connected = false;
    this.info = { model: '', name: '', inputs: [], audio: [], pgm: null, pvw: null };
    this.retry = null; this.ping = null; this.lastRx = 0;
  }
  connect(host) {
    this.host = host; this.closed = false; this._open();
  }
  _open() {
    if (this.closed) return;
    clearTimeout(this.retry);
    const s = this.sock = net.createConnection({ host: this.host, port: PORT });
    s.setNoDelay(true); s.setKeepAlive(true, 5000);
    s.setTimeout(5000, () => { if (!this.connected) s.destroy(new Error('délai dépassé')); });
    s.on('connect', () => {
      if (this.sock !== s) return;
      this.connected = true; this.lastRx = Date.now(); s.setTimeout(0);
      this.emit('connected');
      this.sendMany(['deviceType', 'deviceName', 'inputList', 'audioMixerInputSourceList', 'pgmIndex', 'pvwIndex'].map(id => ({ id, type: 'get' }))).catch(() => {});
      clearInterval(this.ping);
      // Lien vivant : une question toutes les 5 s ; sans réponse depuis 15 s, on reconnecte
      this.ping = setInterval(() => {
        if (Date.now() - this.lastRx > 15000) { s.destroy(new Error('plus de réponse')); return; }
        this.send({ id: 'pgmIndex', type: 'get' }).catch(() => {});
      }, 5000);
    });
    s.on('data', d => {
      if (this.sock !== s) return;
      this.lastRx = Date.now();
      const [msgs, rest] = unpack(Buffer.concat([this.rest, d]));
      this.rest = rest.length > 65536 ? Buffer.alloc(0) : Buffer.from(rest);
      let changed = false;
      for (const m of msgs) changed = this._onMsg(m) || changed;
      if (changed) this.emit('stateChanged');
    });
    s.on('error', e => { if (this.sock === s) this.emit('error', e); });
    s.on('close', () => {
      if (this.sock !== s) return;
      clearInterval(this.ping);
      const was = this.connected; this.connected = false; this.rest = Buffer.alloc(0);
      if (was) this.emit('disconnected');
      if (!this.closed) this.retry = setTimeout(() => this._open(), 3000);
    });
  }
  _onMsg(m) {
    if (!m || typeof m.id !== 'string') return false;
    const v = Array.isArray(m.value) ? m.value : m.value !== undefined ? [m.value] : [];
    const list = () => String(v.join(',')).split(',').map(Number).filter(n => Number.isFinite(n));
    switch (m.id) {
      case 'deviceType': this.info.model = MODELS[Number(v[0])] || 'GoStream'; return true;
      case 'deviceName': this.info.name = String(v[0] || '').slice(0, 60); return true;
      case 'inputList': this.info.inputs = list(); return true;
      case 'audioMixerInputSourceList': this.info.audio = list(); return true;
      case 'pgmIndex': if (this.info.pgm !== Number(v[0])) { this.info.pgm = Number(v[0]); return true; } return false;
      case 'pvwIndex': if (this.info.pvw !== Number(v[0])) { this.info.pvw = Number(v[0]); return true; } return false;
      default: return false;
    }
  }
  send(obj) { return this.sendMany([obj]); }
  sendMany(list) {
    const s = this.sock;
    if (!s || !this.connected || s.destroyed) return Promise.reject(new Error('non connecté'));
    return new Promise((res, rej) => s.write(Buffer.concat(list.map(pack)), e => (e ? rej(e) : res(true))));
  }
  // Commandes utilisées par Point Vidéo
  preview(src) { return this.send({ id: 'pvwIndex', type: 'set', value: [Number(src)] }); }
  program(src) { return this.send({ id: 'pgmIndex', type: 'set', value: [Number(src)] }); }
  cut() { return this.send({ id: 'cutTransition', type: 'set' }); }
  auto() { return this.send({ id: 'autoTransition', type: 'set' }); }
  // 0 = coupé, 1 = activé, 2 = AFV (audio suit la vidéo)
  audio(src, mode) { return this.send({ id: 'audioMixerEnable', type: 'set', value: [Number(src), Number(mode)] }); }
  disconnect() {
    this.closed = true; this.connected = false;
    clearTimeout(this.retry); clearInterval(this.ping);
    if (this.sock) { try { this.sock.destroy(); } catch {} }
    this.sock = null;
  }
}

module.exports = { GoStream, pack, unpack, crc16modbus, sourceName, PORT };
