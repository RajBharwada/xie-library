import { LoaderCircle } from 'lucide-react';

interface LoadingProps {
  message?: string;
}

export default function Loading({ message = 'Loading...' }: LoadingProps) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle className="loading-spinner" size={24} />
      <p>{message}</p>
    </div>
  );
}
