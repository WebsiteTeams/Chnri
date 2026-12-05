import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client.js';
import { clearCompare, readCompare, subscribeCompare, toggleCompare } from '../../utils/compare.js';
import { area, money, rupees, titleCase, TYPE_LABEL, PURPOSE_LABEL } from '../../utils/format.js';
import { Modal } from '../ui.jsx';
import { X } from '../Icons.jsx';

const ROWS = [
  ['Price', (p) => money(p.price)],
  ['Purpose', (p) => PURPOSE_LABEL[p.purpose]],
  ['Type', (p) => TYPE_LABEL[p.property_type]],
  ['Location', (p) => `${p.locality}, ${p.city}`],
  ['BHK', (p) => p.bhk && `${p.bhk} BHK`],
  ['Built-up area', (p) => p.built_up_area && area(p.built_up_area, p.area_unit)],
  ['Plot area', (p) => p.specs?.plot_area && area(p.specs.plot_area, p.area_unit)],
  ['Price per unit area', (p) => p.pricing?.rate_per_unit && `${rupees(p.pricing.rate_per_unit)} / ${p.area_unit}`],
  ['Furnishing', (p) => p.furnishing && titleCase(p.furnishing)],
  ['Facing', (p) => p.facing],
  ['Possession', (p) => p.possession && titleCase(p.possession)],
  ['Amenities', (p) => p.amenities?.join(', ')],
  ['RNI verified', (p) => (p.is_verified ? 'Yes' : 'No')],
];

/** The shortlist being compared: a bar at the bottom, and a side-by-side table
 *  built from what is public right now. */
export default function CompareTray() {
  const [list, setList] = useState(readCompare);
  const [rows, setRows] = useState(null); // null = closed
  const [loading, setLoading] = useState(false);
  useEffect(() => subscribeCompare(setList), []);

  async function open() {
    setLoading(true);
    const found = await Promise.all(list.map((item) => api.get(`/properties/${item.id}`)
      .then((r) => r.data.data)
      .catch((e) => { if (e.response?.status === 404) toggleCompare(item); return null; })));
    setLoading(false);
    setRows(found.filter((p) => p && !['pending', 'rejected', 'approved'].includes(p.status)));
  }

  if (!list.length) return null;
  return (
    <>
      <div className="compare-tray" role="region" aria-label="Compare properties">
        <ul>
          {list.map((p) => (
            <li key={p.id}>
              {p.cover_image && <img src={p.cover_image} alt="" />}
              <span className="clamp-1">{p.title}</span>
              <button type="button" onClick={() => toggleCompare(p)} aria-label={`Stop comparing ${p.title}`}><X /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-xs btn-ghost" onClick={clearCompare}>Clear</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={list.length < 2 || loading} onClick={open}>
          {loading ? 'Loading…' : list.length < 2 ? 'Choose one more' : `Compare ${list.length}`}
        </button>
      </div>

      {rows && (
        <div className="compare-modal">
          <Modal title="Compare properties" onClose={() => setRows(null)}>
            {rows.length < 2 ? <p className="muted">Fewer than two of these listings are still public.</p> : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr><th scope="col">Detail</th>{rows.map((p) => <th scope="col" key={p.id}><Link to={`/property/${p.slug}`} className="strong">{p.title}</Link></th>)}</tr>
                  </thead>
                  <tbody>
                    {ROWS.filter(([, value]) => rows.some(value)).map(([label, value]) => (
                      <tr key={label}><th scope="row">{label}</th>{rows.map((p) => <td key={p.id}>{value(p) || <span className="muted">Not given</span>}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Modal>
        </div>
      )}
    </>
  );
}
