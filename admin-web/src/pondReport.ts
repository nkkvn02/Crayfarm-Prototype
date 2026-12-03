export const ranges = {day:'24 hours', week:'7 days', month:'30 days'} as const;
export type ReportRange = keyof typeof ranges;
export const sensors = [
  {key:'temperature', label:'Temperature', unit:'°C'},
  {key:'ph', label:'pH', unit:''},
  {key:'turbidity', label:'Relative turbidity', unit:'%'},
  {key:'tds', label:'TDS', unit:'ppm'},
  {key:'waterLevel', label:'Water level', unit:'cm'},
] as const;
type Sensor = typeof sensors[number]['key'];
type Cell = string|number|null;

export type PondReport = {
  farmName:string; pondName:string; currentDeviceId:string; farmId:string; pondId:string;
  start:number; end:number; range:ReportRange;
  readings:Array<{recordedAt:number; values:Record<Sensor, number|null>}>;
  thresholds:Record<Sensor, [number|null,number]>;
  alerts:Array<{
    createdAt:number; type:string; sensor:string; title:string; severity:string; message:string; suggestedAction:string;
    value:number|null; threshold:number|null; unit:string; acknowledged:boolean; acknowledgedAt:number|null;
    resolved:boolean; resolvedAt:number|null;
  }>;
};

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23',
});
export const reportDate = (value:number|null) =>
  value !== null && value > 0 && value <= 8640000000000000 ? dateFormatter.format(value) : '';
const percent = (value:number|null) => value === null ? null : value.toFixed(1);
const ratio = (part:number, total:number) => total ? part / total * 100 : null;
const issueName = (alert:PondReport['alerts'][number]) => alert.title.trim() || alert.type.replaceAll('_',' ').trim() || 'Uncategorized alert';

export function reportSummary(report:PondReport) {
  const total = report.readings.length;
  const metrics = sensors.flatMap(sensor => {
    const values = report.readings.map(row => row.values[sensor.key]).filter(value => value !== null);
    if (!values.length) return [];
    const [min,max] = report.thresholds[sensor.key];
    return [{...sensor, samples:values.length, availability:ratio(values.length,total),
      compliance:ratio(values.filter(value => (min === null || value >= min) && value <= max).length, values.length),
      minimum:Math.min(...values), average:values.reduce((sum,value) => sum+value,0) / values.length, maximum:Math.max(...values)}];
  });
  const issues = new Map<string,number>();
  for (const alert of report.alerts) {
    const name = issueName(alert);
    issues.set(name,(issues.get(name) ?? 0)+1);
  }
  const [topIssue,topCount] = [...issues].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))[0] ?? ['',0];
  return {metrics, availability:ratio(metrics.reduce((sum,metric) => sum+metric.samples,0),total*metrics.length),
    warning:report.alerts.filter(alert => alert.severity.toLowerCase() === 'warning').length,
    critical:report.alerts.filter(alert => alert.severity.toLowerCase() === 'critical').length,
    resolved:report.alerts.filter(alert => alert.resolved).length,
    acknowledged:report.alerts.filter(alert => alert.acknowledged).length, topIssue, topCount};
}

export function reportTables(report:PondReport) {
  const summary = reportSummary(report);
  return {
    overview:[
      ['Farm',report.farmName],['Pond',report.pondName],['Currently assigned device',report.currentDeviceId || 'Unassigned'],
      ['Report period',ranges[report.range]],['From',reportDate(report.start)],['Through',reportDate(report.end)],['Timezone','Asia/Manila'],
      ['History records',report.readings.length],['Data availability (%)',percent(summary.availability)],
      ['Alerts',report.alerts.length],['Warning alerts',summary.warning],['Critical alerts',summary.critical],
      ['Resolved alerts',summary.resolved],['Acknowledged alerts',summary.acknowledged],
      ['Most frequent issue',summary.topIssue],['Occurrences',summary.topCount],
    ] as Cell[][],
    sensors:{
      header:['Sensor','Unit','Samples','Total records','Availability %','Compliance %','Minimum','Average','Maximum'],
      rows:summary.metrics.map(metric => [metric.label,metric.unit,metric.samples,report.readings.length,
        percent(metric.availability),percent(metric.compliance),metric.minimum,Number(metric.average.toFixed(2)),metric.maximum]),
    },
    history:{
      header:['Recorded at','Temperature °C','pH','Relative turbidity %','TDS ppm','Water level cm'],
      rows:report.readings.map(row => [reportDate(row.recordedAt),...sensors.map(sensor => row.values[sensor.key])]),
    },
    alerts:{
      header:['Created at','Type','Sensor','Title','Severity','Status','Resolved at','Value','Threshold','Unit','Acknowledged','Acknowledged at','Message','Suggested action'],
      rows:report.alerts.map(alert => [reportDate(alert.createdAt),alert.type,alert.sensor,alert.title,alert.severity,
        alert.resolved ? 'Resolved' : 'Active',reportDate(alert.resolvedAt),alert.value,alert.threshold,alert.unit,
        alert.acknowledged ? 'Yes' : 'No',reportDate(alert.acknowledgedAt),alert.message,alert.suggestedAction]),
    },
  };
}

function csvCell(value:Cell) {
  const safe = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? "'" + value : value;
  return typeof safe === 'string' ? '"' + safe.replaceAll('"','""') + '"' : String(safe ?? '');
}

export function reportCsv(report:PondReport) {
  const tables = reportTables(report);
  const blocks:Cell[][] = [
    ['CRAYSENSE POND REPORT'],...tables.overview,[],
    ['SENSOR SUMMARY'],tables.sensors.header,...tables.sensors.rows,[],
    ['SENSOR HISTORY'],tables.history.header,...tables.history.rows,[],
    ['ALERTS'],tables.alerts.header,...tables.alerts.rows,
  ];
  return '\uFEFF' + blocks.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function reportFilename(report:PondReport, extension:string) {
  const pond = report.pondName.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48) || report.pondId;
  return `craysense-${pond}-${report.range}.${extension}`;
}
