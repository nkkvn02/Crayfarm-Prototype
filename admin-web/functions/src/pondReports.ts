import type {App} from 'firebase-admin/app';
import type {Database, DataSnapshot} from 'firebase-admin/database';
import {key} from './core';
import {shallowRegistryKeys} from './overviewInventory';

const periods = {day:1, week:7, month:30} as const;
const sensors = ['temperature','ph','turbidity','tds','waterLevel'] as const;
const maxRows = 6000;
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const text = (value: unknown, length = 256) => typeof value === 'string' ? value.slice(0, length) : '';

export async function reportLocations(app:App, db:Database, value:unknown, emulatorHost?:string) {
  const path = value == null || value === '' ? ['farms'] : ['farms',key(value),'ponds'];
  const ids = await shallowRegistryKeys(app, path, emulatorHost);
  const nameField = path.length === 1 ? 'farmName' : 'pondName';
  const locations = [];
  for (let offset = 0; offset < ids.length; offset += 50) {
    locations.push(...await Promise.all(ids.slice(offset, offset + 50).map(async id => ({
      id, name:text((await db.ref([...path,id,nameField].join('/')).get()).val()) || id,
    }))));
  }
  return locations.sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function collect<T>(snapshot:DataSnapshot, read:(id:string,row:any)=>T|null) {
  if (snapshot.numChildren() > maxRows) throw new Error('report-too-large');
  const rows:T[] = [];
  snapshot.forEach(child => {
    const row = read(child.key!, child.val());
    if (row) rows.push(row);
  });
  return rows;
}

export async function readPondReport(db: Database, data:Record<string,unknown>, now = Date.now()) {
  const farmId = key(data.farmId), pondId = key(data.pondId);
  if (typeof data.range !== 'string' || !Object.hasOwn(periods, data.range)) throw new Error('invalid-argument');
  const range = data.range as keyof typeof periods;
  const start = now - periods[range] * 86400000;
  const farm = db.ref(`farms/${farmId}`), pond = farm.child(`ponds/${pondId}`);
  const [farmName, pondName, deviceId, rawThresholds] = await Promise.all(
    [farm.child('farmName'), pond.child('pondName'), pond.child('deviceId'), pond.child('thresholds')].map(ref => ref.get()),
  );
  if (!pondName.exists() && !deviceId.exists() && !(await pond.child('active').get()).exists()) throw new Error('not-found');
  const [history, olderHistory, alerts] = await Promise.all([
    pond.child('history').orderByKey().startAt(String(start)).endAt(String(now)).limitToFirst(maxRows + 1).get(),
    // Older Firebase push IDs sort before timestamp keys. Their recordedAt field determines the report period.
    pond.child('history').orderByKey().startAt('-').endBefore('0').limitToLast(maxRows + 1).get(),
    pond.child('alerts').orderByChild('createdAt').startAt(start).endAt(now).limitToFirst(maxRows + 1).get(),
  ]);
  const readHistory = (id:string, row:any) => {
    const recordedAt = number(row?.recordedAt) ?? Number(id);
    if (!Number.isFinite(recordedAt) || recordedAt < start || recordedAt > now) return null;
    return {recordedAt, values:Object.fromEntries(sensors.map(sensor => [
      sensor, row?.[sensor + 'Connected'] === false ? null : number(row?.[sensor]),
    ])) as Record<typeof sensors[number], number|null>};
  };
  const readings = [...collect(history, readHistory), ...collect(olderHistory, readHistory)].sort((a,b) => a.recordedAt-b.recordedAt);
  if (readings.length > maxRows) throw new Error('report-too-large');
  const alertRows = collect(alerts, (_id,row) => {
    const createdAt = number(row?.createdAt);
    if (createdAt === null) return null;
    return {
      createdAt, type:text(row.type), sensor:text(row.sensor), title:text(row.title),
      severity:text(row.severity) || 'warning', message:text(row.message,1000), suggestedAction:text(row.suggestedAction,1000),
      value:number(row.value), threshold:number(row.threshold), unit:text(row.unit,32),
      acknowledged:row.acknowledged === true, acknowledgedAt:number(row.acknowledgedAt),
      resolved:row.resolved === true, resolvedAt:number(row.resolvedAt),
    };
  });
  const raw = rawThresholds.val();
  const threshold = (key:string, fallback:number) => number(raw?.[key]) ?? fallback;
  return {
    farmId, pondId, farmName:text(farmName.val()) || farmId, pondName:text(pondName.val()) || pondId,
    currentDeviceId:text(deviceId.val()), range, start, end:now, readings, alerts:alertRows,
    thresholds:{
      temperature:[threshold('minTemperature',20),threshold('maxTemperature',30)],
      ph:[threshold('minPh',6.5),threshold('maxPh',8.5)],
      turbidity:[null,threshold('maxTurbidity',25)],
      tds:[threshold('minTds',200),threshold('maxTds',500)],
      waterLevel:[number(raw?.maxWaterLevel) === null ? 15 : threshold('minWaterLevel',15),threshold('maxWaterLevel',25)],
    },
  };
}
