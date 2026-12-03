import {jsPDF} from 'jspdf';
import {reportDate, reportTables, type PondReport} from './pondReport';

type Cell = string|number|null;
const clean = (value:Cell) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');

export function buildPondReportPdf(report:PondReport) {
  const pdf = new jsPDF({orientation:'landscape', format:'a4', compress:true});
  const tables = reportTables(report);
  const margin = 14;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const bottom = pdf.internal.pageSize.getHeight()-16;
  const width = pageWidth - margin*2;
  let y = 0;

  function pageHeader() {
    pdf.setFillColor('#142269');
    pdf.rect(0,0,pageWidth,26,'F');
    pdf.setTextColor('#ffffff');
    pdf.setFont('helvetica','bold').setFontSize(16);
    pdf.text('CraySense Pond Report',margin,12);
    pdf.setFont('helvetica','normal').setFontSize(9);
    const location = pdf.splitTextToSize(clean(`${report.farmName} / ${report.pondName}`),width) as string[];
    pdf.text(location.slice(0,2),margin,18);
    pdf.setTextColor('#17204a');
    y = 34;
  }

  function newPage() { pdf.addPage(); pageHeader(); }
  function heading(label:string) {
    pdf.setFont('helvetica','bold').setFontSize(12).setTextColor('#142269');
    pdf.text(label,margin,y);
    y += 5;
  }

  function table(title:string, headers:string[]|null, rows:Cell[][], widths:number[]) {
    if (y + 21 > bottom) newPage();
    heading(title);
    function draw(row:Cell[], header = false, index = 0) {
      pdf.setFont('helvetica', header ? 'bold' : 'normal').setFontSize(8);
      const columns = row.map((value,column) => pdf.splitTextToSize(clean(value),widths[column]-4) as string[]);
      const height = Math.max(1,...columns.map(lines => lines.length))*3.6 + 3;
      if (y + height > bottom && !header) {
        newPage();
        heading(title + ' (continued)');
        if (headers) draw(headers,true);
        pdf.setFont('helvetica','normal').setFontSize(8);
      }
      pdf.setFillColor(header ? '#e6eaff' : index % 2 ? '#f6f7fb' : '#ffffff');
      pdf.rect(margin,y,width,height,'F');
      pdf.setTextColor('#17204a');
      let x = margin;
      columns.forEach((lines,column) => {
        pdf.text(lines,x+2,y+4,{lineHeightFactor:1.27});
        x += widths[column];
      });
      y += height;
    }
    if (headers) draw(headers,true);
    if (rows.length) rows.forEach((row,index) => draw(row,false,index));
    else {
      pdf.setFont('helvetica','normal').setFontSize(9).setTextColor('#586383');
      pdf.text('No records in this period.',margin+2,y+5);
      y += 9;
    }
    y += 10;
  }

  pageHeader();
  const fields = tables.overview;
  const pairs = Array.from({length:Math.ceil(fields.length/2)},(_,i) => [...fields[i*2],...(fields[i*2+1] ?? ['',''])]);
  table('Report summary',null,pairs,[43,91,45,width-179]);
  table('Sensor summary',tables.sensors.header,tables.sensors.rows,[41,20,23,28,32,32,29,30,width-235]);
  if (tables.history.rows.length) newPage();
  table('Sensor history',tables.history.header,tables.history.rows,[62,42,31,52,38,width-225]);
  if (report.alerts.length) newPage();
  table('Alerts',['Timeline (PHT)','Alert','Status','Reading','Details'],report.alerts.map(alert => [
    [`Created ${reportDate(alert.createdAt)}`,
      alert.resolvedAt && `Resolved ${reportDate(alert.resolvedAt)}`,
      alert.acknowledgedAt && `Acknowledged ${reportDate(alert.acknowledgedAt)}`].filter(Boolean).join('\n'),
    [alert.title,alert.type,alert.sensor].filter(Boolean).join('\n'),
    [alert.severity,alert.resolved ? 'Resolved' : 'Active',alert.acknowledged ? 'Acknowledged' : 'Unacknowledged'].join('\n'),
    [alert.value !== null && `Value ${alert.value} ${alert.unit}`.trim(),
      alert.threshold !== null && `Threshold ${alert.threshold} ${alert.unit}`.trim()].filter(Boolean).join('\n'),
    [alert.message,alert.suggestedAction && `Suggested action ${alert.suggestedAction}`].filter(Boolean).join('\n'),
  ]),[57,43,34,38,width-172]);
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page).setFont('helvetica','normal').setFontSize(8).setTextColor('#586383');
    pdf.text(`Times shown in Asia/Manila  |  Page ${page} of ${pages}`,margin,bottom+8);
  }
  return pdf;
}
