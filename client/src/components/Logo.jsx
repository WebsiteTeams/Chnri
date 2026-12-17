import { Link } from 'react-router-dom';
// The 671px original (135 KB) is never shown larger than 46px tall, so the page loads a 252px copy (about 3x the largest size
// used, sharp on high-density screens). The original file is kept in assets/ as the source artwork.
import logoImg from '../../assets/chrni-252.png';

// Source artwork is a 671x372 wordmark — keep that aspect ratio so it
// isn't squashed into the old square icon slot.
const LOGO_ASPECT = 671 / 372;

export function LogoMark({ size = 42, ...rest }) {
  return (
    <img
      src={logoImg}
      alt="RNI Network India"
      width={Math.round(size * LOGO_ASPECT)}
      height={size}
      style={{ objectFit: 'contain' }}
      {...rest}
    />
  );
}

export default function Logo({ to = '/', onDark = false, size = 42 }) {
  return (
    <Link to={to} className={`logo ${onDark ? 'logo-on-dark' : ''}`}>
      <span className="logo-mark"><LogoMark size={size} /></span>
    </Link>
  );
}
