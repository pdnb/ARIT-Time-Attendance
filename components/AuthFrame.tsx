import type { ReactNode } from 'react';

/** The signed-out pages: the system's name beside the form, or above it on a phone. */
export function AuthFrame({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-side">
        <div>
          <p className="auth-name">ระบบลงเวลา ARIT</p>
          <p>เวลาเข้า-ออกงานจากเครื่องสแกน</p>
        </div>
        <div className="auth-art" aria-hidden="true"><i /><i /><i /><i /><i /></div>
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
