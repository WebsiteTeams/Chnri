import { useState } from 'react';
import api from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';

/** A failed download arrives as a blob too, so its message has to be read out. */
async function messageOf(error) {
  try { return JSON.parse(await error.response.data.text()).message; } catch { return 'Could not download the report'; }
}

/** Downloads a report for the chosen period. `reports`: [key, label]. */
export default function TelecallingExport({ reports, period, employeeId }) {
  const toast = useToast();
  const [report, setReport] = useState(reports[0][0]);
  const [busy, setBusy] = useState(false);

  async function download(format) {
    setBusy(true);
    try {
      const { data } = await api.get('/telecalling/export', {
        params: { report, format, employee_id: employeeId, ...period }, responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `rni-telecalling-${report}-${period.from}-to-${period.to}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(await messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <select className="input" style={{ width: 'auto' }} aria-label="Report" value={report} onChange={(e) => setReport(e.target.value)}>
        {reports.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => download('csv')}>Download CSV</button>
      <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => download('xlsx')}>Download Excel</button>
    </div>
  );
}
