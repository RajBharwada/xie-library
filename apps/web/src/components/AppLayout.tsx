import { NavLink, Outlet } from 'react-router-dom';
import { BookOpen, LayoutDashboard, BarChart3, Users, Settings, Menu } from 'lucide-react';

const navigationItems = [
  {
    title: 'Dashboard',
    path: '/dashboard',
    icon: LayoutDashboard,
  },
  {
    title: 'Analytics',
    path: '/analytics',
    icon: BarChart3,
  },
  {
    title: 'People',
    path: '/people',
    icon: Users,
  },
  {
    title: 'Administration',
    path: '/admin',
    icon: Settings,
  },
];

export default function AppLayout() {
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <BookOpen size={26} />
          <span>XIE Library</span>
        </div>

        <nav className="sidebar-navigation">
          <p className="navigation-label">MENU</p>

          {navigationItems.map((item) => {
            const Icon = item.icon;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) => `navigation-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={19} />
                <span>{item.title}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="main-section">
        <header className="topbar">
          <button
            className="icon-button"
            aria-label="Sidebar toggle coming soon"
            title="Sidebar toggle is pending implementation"
            disabled
          >
            <Menu size={21} />
          </button>

          <div className="topbar-actions">
            <span className="user-label">Staff</span>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
