import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { LoadError, Notice, PageLoader } from '../../../components/ui.jsx';
import { PerformanceView, PeriodFilter, defaultPeriod } from './figures.jsx';

export default function MyPerformance() {
  const [period, setPeriod] = useState(defaultPeriod);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.get('/telecalling/me/performance', { params: period })
    .then((r) => { setData(r.data.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [period]);
  useEffect(() => { load(); }, [load]);

  if (error && !data) return <LoadError title="We could not load your performance" message={error} onRetry={load} />;
  if (!data) return <PageLoader label="Adding up your figures…" />;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <h2>My performance</h2>
      <PeriodFilter value={period} onChange={setPeriod} />
      {error && <Notice type="err">{error}</Notice>}
      <PerformanceView p={data} />
    </div>
  );
}
