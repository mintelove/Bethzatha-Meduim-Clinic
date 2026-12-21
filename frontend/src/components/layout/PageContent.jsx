export default function PageContent({ children, className = '' }) {
  return <div className={`page-content page-enter ${className}`.trim()}>{children}</div>;
}
