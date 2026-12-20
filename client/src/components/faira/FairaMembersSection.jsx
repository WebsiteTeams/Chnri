import { useCallback, useEffect, useState } from 'react';
import api, { apiBase } from '../../api/client.js';
import Carousel from '../Carousel.jsx';
import { Avatar, LoadError } from '../ui.jsx';
import { Reveal } from '../motion.jsx';
import { Award } from '../Icons.jsx';

function MemberCard({ m }) {
  return (
    <article className="fm-card">
      <Avatar src={m.has_photo ? `${apiBase}/home/faira-members/${m.id}/photo` : null} name={m.name}
              size="avatar-xl" className="avatar-ring" />
      <h3>{m.name}</h3>
      <div className="fm-role">{m.designation}</div>
      {m.company_name && <div className="fm-co">{m.company_name}</div>}
    </article>
  );
}

function Board({ title, members }) {
  if (!members.length) return null;
  return (
    <div className="fm-board">
      <h3 className="fm-board-title">{title}</h3>
      <Carousel label={title.toLowerCase()} perView={4}>
        {members.map((m) => <MemberCard key={m.id} m={m} />)}
      </Carousel>
    </div>
  );
}

/** Home page: verified FAIRA members (who agreed to be shown) by board. Hidden when there are none. */
export default function FairaMembersSection() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    api.get('/home/faira-members').then((r) => setData(r.data.data))
      // 404: an older server without this route, so there is nothing to show
      .catch((e) => { if (e?.response?.status !== 404) setFailed(true); });
  }, []);
  useEffect(() => { load(); }, [load]);
  if (failed) {
    return (
      <section className="section">
        <div className="container"><LoadError title="We could not load the FAIRA members" onRetry={load} /></div>
      </section>
    );
  }
  if (!data || (!data.national.length && !data.state.length)) return null;
  return (
    <section className="section section-tint" aria-labelledby="home-faira">
      <div className="container">
        <div className="sec-head">
          <div>
            <span className="eyebrow"><Award style={{ width: 14, height: 14 }} /> Verified by RNI</span>
            <h2 id="home-faira">FAIRA Members</h2>
            <p>Federation of All India Real Estate Association board members on RNI.</p>
          </div>
        </div>
        <Reveal>
          <Board title="National Board Members" members={data.national} />
          <Board title="State Board Members" members={data.state} />
        </Reveal>
      </div>
    </section>
  );
}
