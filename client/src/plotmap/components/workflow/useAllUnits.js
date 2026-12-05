import { useCallback, useEffect, useMemo, useState } from 'react';
import { propertyService } from '../../services';

/** Every saved unit of the map, for the preview and the publish review: the
 *  floor being edited from the editor, the others from the server. */
export default function useAllUnits(mapId, floorId, items, needed) {
  const [others, setOthers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    if (!floorId) return; // a land layout is wholly on screen
    setLoading(true);
    setError('');
    propertyService.list(mapId)
      .then((data) => setOthers(data.filter((u) => String(u.floorId) !== String(floorId))))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [mapId, floorId]);

  useEffect(() => { if (needed) reload(); }, [needed, reload]);

  const units = useMemo(() => [...others, ...items.filter((i) => !i.isNew)], [others, items]);
  return { units, loading, error, reload };
}
