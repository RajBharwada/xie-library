import { Link } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="not-found-state">
      <CircleHelp size={48} />
      <h1>404 - Page Not Found</h1>
      <p>The page you are looking for doesn't exist.</p>
      <Link to="/dashboard">Return to Dashboard</Link>
    </div>
  );
}
