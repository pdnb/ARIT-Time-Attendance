import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { ssoLogin } from '../../../../lib/login.ts';
import { finishSignIn, oauthConfig, OAuthError, type OAuthConfig, type OAuthErrorKind } from '../../../../lib/oauth.ts';
import { setLoginError, setSessionCookie, takePending } from '../../../../lib/session.ts';

const MESSAGES: Record<OAuthErrorKind, string> = {
  cancelled: 'ยกเลิกการเข้าสู่ระบบแล้ว',
  expired: 'การเข้าสู่ระบบหมดเวลา กรุณาลองใหม่',
  failed: 'ติดต่อระบบบัญชีมหาวิทยาลัยไม่สำเร็จ กรุณาลองใหม่',
  'no-code': 'บัญชีมหาวิทยาลัยนี้ไม่มีรหัสบุคลากร ติดต่อผู้ดูแลระบบ',
};

/** Signs the person in, or returns what to tell them. */
async function signIn(config: OAuthConfig, params: URLSearchParams): Promise<string | null> {
  const pending = await takePending();
  try {
    const staff = await finishSignIn(config, params, pending);
    const result = await ssoLogin(staff);
    if ('token' in result) {
      await setSessionCookie(result.token);
      return null;
    }
    return result.error === 'unknown' ? `ยังไม่มีรหัสบุคลากร ${staff} ใน SRU TimeView แจ้งรหัสนี้กับผู้ดูแลระบบ` : 'บัญชีนี้ถูกปิดหรือพ้นวันสิ้นสุดงานแล้ว ติดต่อผู้ดูแลระบบ';
  } catch (e) {
    if (!(e instanceof OAuthError)) console.error('University sign-in', e);
    else if (e.kind === 'failed' || e.kind === 'no-code') console.error('University sign-in:', e.message);
    return MESSAGES[e instanceof OAuthError ? e.kind : 'failed'];
  }
}

export async function GET(request: NextRequest) {
  const config = oauthConfig();
  if (!config) redirect('/login');
  const problem = await signIn(config, request.nextUrl.searchParams);
  if (!problem) redirect('/');
  await setLoginError(problem);
  redirect('/login');
}
