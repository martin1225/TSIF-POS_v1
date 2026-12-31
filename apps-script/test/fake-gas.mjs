// Small fakes of the Apps Script services, enough to run Code.gs in Node.
// Used by run-tests.mjs and by the PWA's local mock server (web/dev/mock-server.mjs).
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

/* ---------- fakes ---------- */
export class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.data[this.r - 1 + i] || [];
      out.push(Array.from({ length: this.nc }, (_, j) => row[this.c - 1 + j] ?? ''));
    }
    return out;
  }
  setValues(v) {
    assert.equal(v.length, this.nr, 'setValues row count');
    v.forEach((row, i) => {
      assert.equal(row.length, this.nc, 'setValues col count');
      const target = (this.sh.data[this.r - 1 + i] ||= []);
      row.forEach((x, j) => { target[this.c - 1 + j] = x; });
    });
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  insertCheckboxes() { return this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(false))); }
  setFontWeight() { return this; }
  clearContent() {
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.data[this.r - 1 + i];
      if (row) for (let j = 0; j < this.nc; j++) if (this.c - 1 + j < row.length) row[this.c - 1 + j] = '';
    }
    return this;
  }
}
export class Sheet {
  constructor(name, data = []) { this.name = name; this.data = data; }
  getName() { return this.name; }
  getLastRow() { let n = this.data.length; while (n && !this.data[n - 1].some((x) => x !== '' && x != null)) n--; return n; }
  getMaxRows() { return Math.max(this.data.length, 2); }
  getLastColumn() { return Math.max(0, ...this.data.map((r) => r.length)); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return new Range(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  appendRow(row) { this.data[this.getLastRow()] = [...row]; }
  setFrozenRows() {}
}
const book = (sheets) => ({
  getSheetByName: (n) => sheets[n] || null,
  insertSheet: (n) => (sheets[n] = new Sheet(n)),
  setSpreadsheetTimeZone() {}, setSpreadsheetLocale() {},
});
/** sheets: the bound spreadsheet's tabs; others: { spreadsheetId: tabs } for openById. */
export function makeContext(sheets, others = {}) {
  const props = {};
  const drive = { folders: {}, fail: false };
  const ss = book(sheets);
  const pad = (n) => String(n).padStart(2, '0');
  const ctx = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss, flush() {},
      openById: (id) => { if (!others[id]) throw new Error('No access to ' + id); return book(others[id]); },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; },
    }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }),
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      base64Decode: (b) => [...Buffer.from(b, 'base64')],
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
      formatDate: (d, _tz, f) => f
        .replace('yyyy', d.getFullYear()).replace('yy', String(d.getFullYear()).slice(2))
        .replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate())),
    },
    Logger: { log() {} },
    // Drive: folders and files in memory. drive.fail = true makes saving a file throw.
    DriveApp: {
      getFolderById: (id) => { const f = drive.folders[id]; if (!f) throw new Error('No folder ' + id); return f; },
      createFolder: (name) => {
        const id = 'folder' + (Object.keys(drive.folders).length + 1);
        const folder = drive.folders[id] = {
          name, files: [], getId: () => id, getUrl: () => 'https://drive.google.com/drive/folders/' + id,
          createFile: (blob) => {
            if (drive.fail) throw new Error('Drive is not available');
            const fid = 'file' + (folder.files.length + 1);
            folder.files.push({ id: fid, ...blob });
            return { getUrl: () => 'https://drive.google.com/file/d/' + fid + '/view' };
          },
        };
        return folder;
      },
    },
    __drive: drive,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../Code.gs', import.meta.url), 'utf8'), ctx);
  return ctx;
}

