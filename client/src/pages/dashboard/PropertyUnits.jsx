import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import UnitsManager from '../../components/units/UnitsManager.jsx';

/** /dashboard/property/:id/units — the flats of one building listing. */
export default function PropertyUnits() {
  const { id } = useParams();
  const [property, setProperty] = useState(null);
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="row-between">
        <div style={{ minWidth: 0 }}>
          <h2>Units</h2>
          <p className="muted small mt-1">{property ? property.title : ' '}</p>
        </div>
        <div className="row wrap">
          <Link to="/dashboard/properties" className="btn btn-ghost btn-sm">My properties</Link>
          <Link to={`/dashboard/property/${id}/status`} className="btn btn-outline btn-sm">Verification status</Link>
          <Link to={`/dashboard/property/${id}/edit`} className="btn btn-outline btn-sm">Edit building</Link>
        </div>
      </div>
      <UnitsManager key={id} propertyId={id} onLoaded={(d) => setProperty(d.property)} />
    </div>
  );
}
