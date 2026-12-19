'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  LayoutDashboard,
  Key,
  CheckCircle,
  BarChart2,
  Webhook,
  LogOut,
  FlaskConical,
  Menu,
  X,
  Ticket,
  Smartphone,
  Store,
  Link2,
  ShieldCheck,
  GitBranch,
  Paintbrush,
  Layers,
  Rocket,
  Users,
  Gauge,
  ScanFace,
  ClipboardList,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { getSession, clearSession, Developer } from '@/lib/auth';
import { AfriVerifyLogo, AfriVerifyMark } from '@/components/logo';
import { Copyright, CopyrightBar } from '@/components/copyright';

const nav = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/dashboard/onboarding', label: 'Quickstart', icon: Rocket },
  { href: '/dashboard/api-keys', label: 'API Keys', icon: Key },
  { href: '/dashboard/decisions', label: 'Risk Decisions', icon: ShieldAlert },
  { href: '/dashboard/verifications', label: 'Verifications', icon: CheckCircle },
  { href: '/dashboard/usage', label: 'Usage & Billing', icon: BarChart2 },
  { href: '/dashboard/flows', label: 'Verification Flows', icon: GitBranch },
  { href: '/dashboard/webhooks', label: 'Webhooks', icon: Webhook },
  { href: '/dashboard/ussd', label: 'USSD', icon: Smartphone },
  { href: '/dashboard/sandbox', label: 'Sandbox', icon: FlaskConical },
  { href: '/dashboard/live-scan', label: 'Live Scan Lab', icon: ScanFace },
  { href: '/dashboard/evaluation', label: 'Accuracy Studies', icon: ClipboardList },
  { href: '/dashboard/redeem-voucher', label: 'Redeem Voucher', icon: Ticket },
  { href: '/dashboard/afriapp', label: 'AfriApp Store', icon: Store },
  { href: '/dashboard/inquiries', label: 'Inquiries', icon: Link2 },
  { href: '/dashboard/compliance', label: 'Compliance', icon: ShieldCheck },
  { href: '/dashboard/white-label', label: 'White Label', icon: Paintbrush },
  { href: '/dashboard/provider-settings', label: 'ID Providers', icon: Layers },
  { href: '/dashboard/team', label: 'Team', icon: Users },
  { href: '/dashboard/rate-limits', label: 'Rate Limits', icon: Gauge },
  { href: '/dashboard/security', label: 'Account Security', icon: Lock },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [developer, setDeveloper] = useState<Developer | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const session = getSession();
    if (!session) {
      router.replace('/login');
    } else {
      setDeveloper(session.developer);
    }
  }, [router]);

  // Close drawer on route change
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  function handleLogout() {
    clearSession();
    router.push('/');
  }

  if (!developer) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const SidebarContent = () => (
    <>
      <div className="h-14 flex items-center px-4 border-b border-white/10">
        <AfriVerifyLogo size={26} textSize="text-sm" />
      </div>

      <nav className="flex-1 px-2 py-3 space-y-0.5">
        {nav.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-indigo-500/10 text-indigo-400'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 px-2 py-2 mb-1">
          <div className="w-7 h-7 rounded-full bg-indigo-500/20 flex items-center justify-center text-xs font-bold text-indigo-400">
            {developer.full_name?.[0]?.toUpperCase() ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-medium text-white truncate">{developer.company_name}</div>
            <div className="text-xs text-slate-500 truncate">{developer.email}</div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-2 w-full px-3 py-2 text-xs text-slate-500 hover:text-red-400 hover:bg-red-500/5 rounded-lg transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-slate-950 flex">
      {/* Mobile overlay backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/60 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Mobile drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-56 bg-slate-900 border-r border-white/10 flex flex-col transform transition-transform duration-200 md:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <SidebarContent />
      </aside>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-56 shrink-0 bg-slate-900 border-r border-white/10 flex-col">
        <SidebarContent />
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile top bar */}
        <header className="h-14 flex items-center px-4 gap-3 bg-slate-900 border-b border-white/10 md:hidden">
          <button
            onClick={() => setSidebarOpen(true)}
            className="text-slate-400 hover:text-white transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <AfriVerifyLogo size={24} textSize="text-sm" />
          {sidebarOpen && (
            <button
              onClick={() => setSidebarOpen(false)}
              className="ml-auto text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </header>

        <main className="flex-1 overflow-auto">{children}</main>
        <CopyrightBar />
      </div>
    </div>
  );
}
