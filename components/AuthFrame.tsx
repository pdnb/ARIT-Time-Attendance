import type { ReactNode } from 'react';
import { Logo } from './Logo.tsx';

/** The signed-out pages: the system's name beside the form, or above it on a phone. */
export function AuthFrame({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-side">
        <div>
          <p className="auth-name"><Logo size={56} />SRU TimeView</p>
          <p>ระบบตรวจสอบเวลาปฏิบัติงานบุคลากร</p>
        </div>
        <div className="auth-art" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        <p className="tagline" lang="en">Your Time, Clearly Seen.</p>
      </div>
      <div className="auth-form">
        <div className="auth-body">
          <h1>{title}</h1>
          <p className="muted">{sub}</p>
          {children}
        </div>
      </div>
    </main>
  );
}
