import { Link } from 'react-router-dom';
import '../../styles/mam-studio-badge.css';

export const MAM_STUDIO_LOGO_SRC = '/assets/logo/mam-app-studio-logo.jpg';

/**
 * Reusable glowing footer link to the MaM App Studio About Us page (/about).
 * Preserves the official circular logo proportions and neon-green glow pulse
 * across all Bethzatha authentication pages and screen sizes.
 */
export function AboutStudioFooterLink({
  to = '/about',
  variant = 'inline',
  className = '',
  testId = 'about-mam-studio-link',
}) {
  const wrapClass = [
    'mam-footer-link-wrap',
    variant === 'auth-card' ? 'mam-footer-link-wrap--auth-card' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapClass}>
      <Link
        to={to}
        data-testid={testId}
        className="mam-footer-link"
        aria-label="About MaM App Studio — opens company profile"
      >
        <span className="mam-footer-logo" aria-hidden="true">
          <span className="mam-footer-logo__halo" />
          <span className="mam-footer-logo__ring">
            <img
              src={MAM_STUDIO_LOGO_SRC}
              alt=""
              draggable={false}
              className="mam-footer-logo__img"
            />
          </span>
        </span>
        <span className="mam-footer-link__label">About MaM App Studio</span>
      </Link>
    </div>
  );
}

export default AboutStudioFooterLink;
