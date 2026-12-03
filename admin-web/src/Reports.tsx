import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {AlertTriangle, Download, FileText} from 'lucide-react';
import {ranges, reportCsv, reportDate, reportFilename, reportSummary, type PondReport, type ReportRange} from './pondReport';

export type ReportLocation = {farmId:string; pondId:string};
type Location = {id:string; name:string};
type Props = {active:boolean; location:ReportLocation|null; api:(name:string,data?:unknown)=>Promise<any>};

const percent = (value:number|null) => value === null ? '—' : `${value.toFixed(1)}%`;
const metricNumber = new Intl.NumberFormat(undefined,{maximumFractionDigits:2});

export default function Reports({active,location,api}:Props) {
  const [farms,setFarms] = useState<Location[]|null>(null);
  const [ponds,setPonds] = useState<{farmId:string;items:Location[]}|null>(null);
  const [farmId,setFarm] = useState('');
  const [pondId,setPond] = useState('');
  const [range,setRange] = useState<ReportRange>('day');
  const [report,setReport] = useState<PondReport|null>(null);
  const [loading,setLoading] = useState(false);
  const [exporting,setExporting] = useState(false);
  const [error,setError] = useState('');
  const selectedPonds = ponds?.farmId === farmId ? ponds.items : null;
  const matchingReport = report?.farmId === farmId && report.pondId === pondId && report.range === range ? report : null;
  const summary = useMemo(() => matchingReport ? reportSummary(matchingReport) : null, [matchingReport]);

  useEffect(() => {
    if (!location) return;
    setFarm(location.farmId);
    setPond(location.pondId);
    setError('');
  }, [location]);

  useEffect(() => {
    if (!active || farms) return;
    let current = true;
    void api('pondReportLocations').then(items => { if (current) setFarms(items); })
      .catch(() => { if (current) setError('Farms could not be loaded.'); });
    return () => { current = false; };
  }, [active, api, farms]);

  useEffect(() => {
    if (!active || !farmId || ponds?.farmId === farmId) return;
    let current = true;
    void api('pondReportLocations',{farmId}).then(items => { if (current) setPonds({farmId,items}); })
      .catch(() => { if (current) setError('Ponds could not be loaded.'); });
    return () => { current = false; };
  }, [active, api, farmId, ponds]);

  async function load(event:FormEvent) {
    event.preventDefault();
    if (loading || !selectedPonds?.some(pond => pond.id === pondId)) return;
    setLoading(true);
    setError('');
    try { setReport(await api('pondReport',{farmId,pondId,range})); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The report could not be loaded.'); }
    finally { setLoading(false); }
  }

  function downloadCsv(data:PondReport) {
    const url = URL.createObjectURL(new Blob([reportCsv(data)],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = reportFilename(data,'csv');
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  async function downloadPdf(data:PondReport) {
    setExporting(true);
    setError('');
    try {
      const {buildPondReportPdf} = await import('./pondReportPdf');
      buildPondReportPdf(data).save(reportFilename(data,'pdf'));
    } catch { setError('The PDF could not be generated. Please try again.'); }
    finally { setExporting(false); }
  }

  return <>
    <form className="panel report-filters" onSubmit={event => void load(event)}>
      <label>Farm
        <select required value={farmId} disabled={loading || !farms}
          onChange={event => {setFarm(event.target.value);setPond('');setError('');}}>
          <option value="">{!farms ? 'Loading farms…' : farms.length ? 'Select a farm' : 'No farms'}</option>
          {farms?.map(farm => <option key={farm.id} value={farm.id}>{farm.name}</option>)}
        </select>
      </label>
      <label>Pond
        <select required value={pondId} disabled={loading || !selectedPonds?.length}
          onChange={event => {setPond(event.target.value);setError('');}}>
          <option value="">{!farmId ? 'Choose a farm first' : !selectedPonds ? 'Loading ponds…' : selectedPonds.length ? 'Select a pond' : 'No ponds'}</option>
          {selectedPonds?.map(pond => <option key={pond.id} value={pond.id}>{pond.name}</option>)}
        </select>
      </label>
      <label>Report period
        <select value={range} disabled={loading} onChange={event => setRange(event.target.value as ReportRange)}>
          {Object.entries(ranges).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button disabled={loading || !selectedPonds?.some(pond => pond.id === pondId)}>
        <FileText size={16} aria-hidden="true"/>{loading ? 'Loading…' : 'View report'}
      </button>
    </form>
    {error && <p role="alert" className="error"><AlertTriangle size={16} aria-hidden="true"/>{error}</p>}
    {matchingReport && summary && (
      <section className="report-content">
        <div className="report-heading">
          <div>
            <h2>{matchingReport.pondName}</h2>
            <p>{matchingReport.farmName} · {ranges[matchingReport.range]} ending {reportDate(matchingReport.end)} PHT</p>
            {matchingReport.currentDeviceId && <small>Currently assigned device {matchingReport.currentDeviceId}</small>}
          </div>
          <div className="report-actions">
            <button type="button" className="secondary" onClick={() => downloadCsv(matchingReport)}>
              <Download size={16} aria-hidden="true"/>Download CSV
            </button>
            <button type="button" className="secondary" disabled={exporting} onClick={() => void downloadPdf(matchingReport)}>
              <Download size={16} aria-hidden="true"/>{exporting ? 'Preparing PDF…' : 'Download PDF'}
            </button>
          </div>
        </div>
        <dl className="report-stats">
          <div className="panel"><dt>History records</dt><dd>{matchingReport.readings.length.toLocaleString()}</dd></div>
          <div className="panel"><dt>Data availability</dt><dd>{percent(summary.availability)}</dd></div>
          <div className="panel"><dt>Alerts</dt><dd>{matchingReport.alerts.length.toLocaleString()}</dd>
            <small>{summary.warning} warning · {summary.critical} critical</small>
          </div>
        </dl>
        <section className="report-section">
          <h2>Sensor summary</h2>
          {summary.metrics.length ? (
            <div className="report-table panel"><table>
              <thead><tr>{['Sensor','Samples','Availability','Compliance','Minimum','Average','Maximum'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{summary.metrics.map(metric => <tr key={metric.key}>
                <td>{metric.label}{metric.unit && ` (${metric.unit})`}</td><td>{metric.samples}</td>
                <td>{percent(metric.availability)}</td><td>{percent(metric.compliance)}</td>
                {[metric.minimum,metric.average,metric.maximum].map((value,index) => <td key={index}>{metricNumber.format(value)}</td>)}
              </tr>)}</tbody>
            </table></div>
          ) : <p className="panel empty">No sensor readings in this period.</p>}
        </section>
        <section className="report-section">
          <h2>Alerts</h2>
          {matchingReport.alerts.length ? (
            <div className="panel report-alerts">
              <p>{summary.resolved} resolved · {summary.acknowledged} acknowledged</p>
              {summary.topIssue && <p>Most frequent issue <strong>{summary.topIssue} ({summary.topCount})</strong></p>}
              <ul>{matchingReport.alerts.slice(-8).reverse().map((alert,index) => <li key={index}>
                <div><strong>{alert.title || alert.type || 'Alert'}</strong><small>{reportDate(alert.createdAt)} · {alert.resolved ? 'Resolved' : 'Active'}</small></div>
                <span className={`status ${alert.resolved ? 'enabled' : 'disabled'}`}>{alert.severity}</span>
              </li>)}</ul>
              {matchingReport.alerts.length > 8 && <small>Downloads include every alert in this period.</small>}
            </div>
          ) : <p className="panel empty">No alerts in this period.</p>}
        </section>
      </section>
    )}
  </>;
}
