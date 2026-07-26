const catalyst = require('zcatalyst-sdk-node');

// Maps your app's lowercase collection names to actual Catalyst table names
const TABLE_MAP = {
  users: 'Users',
  firs: 'FIRs',
  suspects: 'Suspects',
  victims: 'Victims',
  witnesses: 'Witnesses',
  evidence: 'Evidence',
  police_stations: 'PoliceStations',
  networks: 'Networks',
  audit_logs: 'AuditLogs',
  cases: 'Cases'
};

class CatalystDb {
  constructor(req) {
    this.catalystApp = catalyst.initialize(req);
  }

  _table(name) {
    return TABLE_MAP[name] || name;
  }

  async getCollection(table) {
    const tableName = this._table(table);
    const query = `SELECT * FROM ${tableName}`;
    const result = await this.catalystApp.zcql().executeZCQLQuery(query);
    return result.map(row => this._flatten(row[tableName]));
  }

  async find(table, predicateFn) {
    const all = await this.getCollection(table);
    return predicateFn ? all.filter(predicateFn) : all;
  }

  async findOne(table, predicateFn) {
    const all = await this.getCollection(table);
    return all.find(predicateFn);
  }

  async insert(table, doc) {
    const tableName = this._table(table);
    const dataStore = this.catalystApp.datastore();
    const zcatalystTable = dataStore.table(tableName);

    const customId = doc.id || doc.custom_id || require('crypto').randomUUID();
    const payload = this._prepareForInsert({ ...doc, custom_id: customId });

    const result = await zcatalystTable.insertRow(payload);
    return this._flatten(result);
  }

  async update(table, customId, updates) {
    const tableName = this._table(table);
    const existing = await this.findOne(table, r => r.custom_id === customId || r.id === customId);
    if (!existing) return null;

    const dataStore = this.catalystApp.datastore();
    const zcatalystTable = dataStore.table(tableName);

    const payload = this._prepareForInsert({ ...updates });
    payload.ROWID = existing.ROWID;

    const result = await zcatalystTable.updateRow(payload);
    return this._flatten(result);
  }

  async delete(table, customId) {
    const tableName = this._table(table);
    const existing = await this.findOne(table, r => r.custom_id === customId || r.id === customId);
    if (!existing) return false;

    const dataStore = this.catalystApp.datastore();
    const zcatalystTable = dataStore.table(tableName);
    await zcatalystTable.deleteRow(existing.ROWID);
    return true;
  }

  async logAction(username, role, action, ip, details) {
    return this.insert('audit_logs', {
      username, role, action, ip, details,
      timestamp: new Date().toISOString()
    });
  }

  // Stringify any object/array fields (e.g. Cases.diary) before insert/update
  _prepareForInsert(doc) {
    const out = { ...doc };
    delete out.id; // 'id' becomes 'custom_id' — don't send raw 'id' to Catalyst
    Object.keys(out).forEach(key => {
      if (typeof out[key] === 'object' && out[key] !== null) {
        out[key] = JSON.stringify(out[key]);
      }
    });
    return out;
  }

  // Parse back any JSON-string fields, and expose custom_id as 'id' for your existing code
  _flatten(row) {
    if (!row) return row;
    const out = { ...row };
    out.id = out.custom_id;
    if (out.diary && typeof out.diary === 'string') {
      try { out.diary = JSON.parse(out.diary); } catch (e) { /* leave as-is */ }
    }
    return out;
  }
}

module.exports = (req) => new CatalystDb(req);