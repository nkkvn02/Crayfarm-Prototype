import {useEffect, useRef, useState, type FormEvent} from 'react';
import {AlertTriangle, Cpu, Download, FileText, Plus, QrCode, RefreshCw, Search, ToggleLeft, ToggleRight, Trash2, X} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import DeviceAssignment from './DeviceAssignment';
import DeviceCreation from './DeviceCreation';
import DeviceActionConfirmation, {type ConfirmedDeviceAction} from './DeviceActionConfirmation';
import {downloadDeviceSetup} from './deviceSetupFile';

type Device = {
  deviceId:string;active:boolean|null;status:string|null;farmId:string|null;pondId:string|null;
  linkedAt:number|null;registeredAt:number|null;authConfigured:boolean;farmName:string|null;pondName:string|null;
};
type Props = {active:boolean;revision:number;actorUid:string;apiKey:string;api:(name:string,data?:unknown)=>Promise<any>;onReport:(farmId:string,pondId:string)=>void;onOperation:(message:string, registryChanged?:boolean)=>Promise<void>};
type DeviceInfo = {displayName:string;maintenanceNotes:string;setupAvailable:boolean};
type DeviceFilters = {search:string;status:string};
const defaultDeviceFilters: DeviceFilters = {search:'',status:''};

function DeviceDetails({device, apiKey, api, onClose, onReport}: {device:Device;apiKey:string;api:Props['api'];onClose:()=>void;onReport:Props['onReport']}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const deviceId = device.deviceId;
  const canScan = /^[A-Z0-9_-]{6,32}$/.test(deviceId);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    void api('deviceInfo', {deviceId})
      .then(result => { if (active) setInfo(result); })
      .catch(() => { if (active) setError('Device information could not be loaded.'); });
    return () => { active = false; };
  }, [api, deviceId]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!info || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const {displayName, maintenanceNotes} = await api('updateDeviceInfo', {
        deviceId, displayName:info.displayName, maintenanceNotes:info.maintenanceNotes,
      });
      setInfo({...info, displayName, maintenanceNotes});
      setNotice('Device info saved.');
    } catch {
      setError('Device information could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function downloadSetup() {
    setDownloading(true);
    setError('');
    try {
      downloadDeviceSetup(await api('deviceSetup', {deviceId}), apiKey);
    } catch {
      setError('Setup file could not be downloaded. Please try again.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <dialog className="device-details panel" ref={dialog} aria-labelledby="device-details-title"
      onClose={onClose} onCancel={event => { if (saving) event.preventDefault(); }}>
      <div className="device-details-heading">
        <div><h2 id="device-details-title">Device info</h2><small>{deviceId}</small></div>
        <button type="button" className="icon-button" aria-label="Close device info" disabled={saving}
          onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      <div className="device-details-body">
        <div className="device-qr">
          <h3>Device QR code</h3>
          {canScan
            ? <QRCodeSVG value={`CRAYFARM_DEVICE:${deviceId}`} size={200} marginSize={4}
                level="M" title={`CraySense device QR code for ${deviceId}`}/>
            : <p>This device ID is incompatible with the Android app’s scanner.</p>}
          {canScan && <small>Scan with the Android app when adding a pond.</small>}
          {info?.setupAvailable && (
            <button type="button" className="secondary compact" disabled={downloading}
              onClick={() => void downloadSetup()}>
              <Download size={15} aria-hidden="true"/>{downloading ? 'Preparing file…' : 'Download setup file'}
            </button>
          )}
          {info && !info.setupAvailable && device.authConfigured && <small>No setup file is saved for this device.</small>}
        </div>
        <div>
          <dl className="device-info-data">
            <dt>Status</dt><dd>{device.status || 'Unknown'}</dd>
            <dt>Farm</dt><dd>{device.farmName || device.farmId || 'Not assigned'}</dd>
            <dt>Pond</dt><dd>{device.pondName || device.pondId || 'Not assigned'}</dd>
            <dt>Linked</dt><dd>{device.linkedAt ? new Date(device.linkedAt).toLocaleString() : '—'}</dd>
          </dl>
          {device.status === 'assigned' && device.farmId && device.pondId && (
            <button type="button" className="secondary compact" disabled={saving} onClick={() => {
              dialog.current?.close();
              if (device.farmId && device.pondId) onReport(device.farmId,device.pondId);
            }}><FileText size={15} aria-hidden="true"/>Current pond report</button>
          )}
          {info && (
            <form className="device-info-form" onSubmit={save}>
              <label>Display name
                <input maxLength={80} value={info.displayName} disabled={saving}
                  onChange={event => { setNotice(''); setInfo({...info, displayName:event.target.value}); }}/>
              </label>
              <label>Maintenance notes
                <textarea rows={3} maxLength={1000} value={info.maintenanceNotes} disabled={saving}
                  onChange={event => { setNotice(''); setInfo({...info, maintenanceNotes:event.target.value}); }}/>
              </label>
              <button disabled={saving}>{saving ? 'Saving…' : 'Save device info'}</button>
            </form>
          )}
          {!info && !error && <p role="status">Loading device info…</p>}
          {error && <p role="alert" className="error">{error}</p>}
          {notice && <p role="status" className="banner">{notice}</p>}
        </div>
      </div>
    </dialog>
  );
}

export default function DeviceRegistry({active,revision,actorUid,apiKey,api,onOperation,onReport}:Props) {
  const [page,setPage]=useState<{devices:Device[];filters:DeviceFilters;cursor:string|null;next:string|null}|null>(null);
  const initialLoad = useRef(false);
  const loadedRevision = useRef(revision);
  const devices = page?.devices ?? [];
  const [search,setSearch]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [showCreation,setShowCreation]=useState(false);
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const [assignmentDevice, setAssignmentDevice] = useState<Device | null>(null);
  const [confirmation, setConfirmation] = useState<{
    action: ConfirmedDeviceAction;
    deviceId: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const pending=sessionStorage.getItem('crayfarm-device-pending');
  async function run(task:()=>Promise<void>){setBusy(true);setError('');try{await task();}catch(reason:any){setError(reason.message||'Request failed.');}finally{setBusy(false);}}
  async function load(filters:DeviceFilters, cursor:string|null = null) {
    const result = await api('deviceDirectory', {cursor, search:filters.search.trim(), status:filters.status});
    setPage({devices:result.devices, filters, cursor, next:result.cursor});
  }
  useEffect(() => {
    if (!active || page || initialLoad.current) return;
    initialLoad.current = true;
    loadedRevision.current = revision;
    void run(async () => {
      try { await load(defaultDeviceFilters); }
      finally { initialLoad.current = false; }
    });
  }, [active, page, revision]);
  useEffect(() => {
    if (!active || !page || loadedRevision.current === revision) return;
    loadedRevision.current = revision;
    void run(() => load(page.filters, page.cursor));
  }, [active, page, revision]);
  const refresh = () => load(page?.filters ?? defaultDeviceFilters, page?.cursor);
  async function perform(request:any) {
    sessionStorage.setItem('crayfarm-device-pending', JSON.stringify(request));
    const result = await api(request.actorUid ? 'reconcileDeviceOperation' : 'mutateDevice',
      request.actorUid ? {operationId:request.operationId} : request);
    const succeeded = result.status === 'succeeded';
    if (succeeded || result.status === 'failed') sessionStorage.removeItem('crayfarm-device-pending');
    if (result.status === 'failed') throw new Error(result.message || 'The device could not be updated.');
    const labels:Record<string,string> = {register:'registered', activate:'activated', deactivate:'deactivated', delete:'deleted'};
    const message = succeeded ? `Device ${result.deviceId} ${labels[result.action]}.` : `Device ${result.deviceId}: request in progress.`;
    await Promise.all([
      onOperation(message, succeeded && ['register','delete'].includes(result.action)),
      refresh(),
    ]);
  }
  function changeDevice(deviceId:string, action:'activate'|ConfirmedDeviceAction) {
    return perform({deviceId,action,operationId:`${Date.now()}_${crypto.randomUUID()}`});
  }
  return <>
    {confirmation && <DeviceActionConfirmation action={confirmation.action} deviceId={confirmation.deviceId}
      onConfirm={() => run(() => changeDevice(confirmation.deviceId, confirmation.action))}
      onClose={() => {
        const {trigger} = confirmation;
        setConfirmation(null);
        if (trigger.isConnected && !trigger.disabled) trigger.focus();
        else searchInput.current?.focus();
      }}/>}
    <DeviceCreation open={showCreation} actorUid={actorUid} apiKey={apiKey} api={api} onClose={() => setShowCreation(false)}
      onCreated={deviceId => void run(async () => {
        await Promise.all([refresh(), onOperation(`Device ${deviceId} created.`, true)]);
      })}/>
    {assignmentDevice && <DeviceAssignment
      deviceId={assignmentDevice.deviceId}
      from={assignmentDevice.farmId && assignmentDevice.pondId
        ? {farmId: assignmentDevice.farmId, pondId: assignmentDevice.pondId} : null}
      currentLabel={assignmentDevice.farmId && assignmentDevice.pondId
        ? `${assignmentDevice.farmName || assignmentDevice.farmId} / ${assignmentDevice.pondName || assignmentDevice.pondId}`
        : 'Unassigned'}
      api={api} onClose={() => setAssignmentDevice(null)}
      onSaved={() => void run(async () => {
        await refresh();
        await onOperation(`Assignment updated for ${assignmentDevice.deviceId}.`);
      })}/>}
    {selectedDevice && <DeviceDetails key={selectedDevice.deviceId} device={selectedDevice}
      apiKey={apiKey} api={api} onReport={onReport} onClose={() => setSelectedDevice(null)}/>}
    {error&&<p role="alert" className="error"><AlertTriangle size={18}/>{error}</p>}
    {pending&&<div className="banner device-recovery"><span><AlertTriangle size={18}/>An earlier device request may need reconciliation.</span><button className="secondary compact" disabled={busy} onClick={()=>void run(()=>perform(JSON.parse(pending)))}><RefreshCw size={15}/>Recover</button></div>}
    <div className="device-toolbar"><form onSubmit={event=>{event.preventDefault();void run(()=>load({search,status}));}}><div className="search-field"><Search size={17}/><input ref={searchInput} aria-label="Search Device ID" placeholder="Search device ID" value={search} onChange={event=>setSearch(event.target.value)}/></div><select aria-label="Device status" value={status} onChange={event=>setStatus(event.target.value)}><option value="">All states</option><option value="available">Available</option><option value="assigned">Assigned</option><option value="inactive">Inactive</option></select><button className="secondary" disabled={busy}><Search size={16}/>Search</button></form><button type="button" disabled={busy} onClick={()=>setShowCreation(true)} aria-haspopup="dialog"><Plus size={17}/>Create device</button></div>
    <div className="device-grid">
      {devices.map(device => (
        <article className="device-card" key={device.deviceId}>
          <div className="device-card-head">
            <span className="device-icon"><Cpu size={20}/></span>
            <div><h2>{device.deviceId}</h2><small>{device.status === 'provisioning' ? 'Sign-in setup pending' : device.authConfigured ? 'Authentication configured' : 'Authentication missing'}</small></div>
            <span className={`status ${device.status === 'available' || device.status === 'assigned' ? 'enabled' : 'disabled'}`}><i/>{device.status === 'provisioning' ? 'Setting up' : device.status || 'Unknown'}</span>
          </div>
          <dl>
            <dt>Farm</dt><dd>{device.farmName || device.farmId || 'Not assigned'}</dd>
            <dt>Pond</dt><dd>{device.pondName || device.pondId || 'Not assigned'}</dd>
            <dt>Registered</dt><dd>{device.registeredAt ? new Date(device.registeredAt).toLocaleString() : 'Unknown'}</dd>
          </dl>
          <div className="device-actions">
            <button className="secondary compact" disabled={device.status === 'provisioning'} onClick={() => setSelectedDevice(device)}
              aria-label={`Device info for ${device.deviceId}`}><QrCode size={16}/>Device info</button>
            {device.active === true && (device.status === 'available' || device.status === 'assigned') &&
              <button className="secondary compact" disabled={busy} onClick={() => setAssignmentDevice(device)}>
                {device.status === 'assigned' ? 'Change assignment' : 'Assign to pond'}
              </button>}
            {device.status !== 'assigned' && device.status !== 'provisioning' && (
              <button className="secondary compact" disabled={busy || !!pending}
                aria-haspopup={device.active === false ? undefined : 'dialog'}
                onClick={event => {
                  if (device.active === false) {
                    if (window.confirm(`Activate ${device.deviceId}?`)) void run(() => changeDevice(device.deviceId, 'activate'));
                  } else {
                    setConfirmation({action:'deactivate', deviceId:device.deviceId, trigger:event.currentTarget});
                  }
                }}>
                {device.active === false ? <ToggleRight size={16}/> : <ToggleLeft size={16}/>}
                {device.active === false ? 'Activate' : 'Deactivate'}
              </button>
            )}
            {device.status === 'inactive' && device.active === false && !device.farmId && !device.pondId && (
              <button className="secondary compact device-delete" disabled={busy || !!pending} aria-haspopup="dialog"
                onClick={event => setConfirmation({action:'delete', deviceId:device.deviceId, trigger:event.currentTarget})}>
                <Trash2 size={16} aria-hidden="true"/>Delete device
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
    {!devices.length&&!busy&&<p className="empty panel">No devices found.</p>}
    <div className="pagination"><span/><button className="secondary" disabled={!page?.next||busy} onClick={()=>{if(page?.next)void run(()=>load(page.filters,page.next));}}>Next page</button></div>
  </>;
}
