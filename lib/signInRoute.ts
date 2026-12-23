// The two steps of signing in elsewhere, shared by /login/sso and /login/thaid.
import { redirect } from 'next/navigation';
import { citizenHash } from './citizenId.ts';
import { ssoLogin } from './login.ts';
import { beginSignIn, finishSignIn, oauthConfig, OAuthError, providerName, type OAuthConfig, type OAuthErrorKind, type Provider } from './oauth.ts';
import { keepPending, setLoginError, setSessionCookie, takePending } from './session.ts';

const COMMON = { cancelled: 'ยกเลิกการเข้าสู่ระบบแล้ว', expired: 'การเข้าสู่ระบบหมดเวลา กรุณาลองใหม่' };
const MESSAGES: Record<Provider, Record<OAuthErrorKind, string>> = {
  sso: { ...COMMON, failed: 'ติดต่อระบบบัญชีมหาวิทยาลัยไม่สำเร็จ กรุณาลองใหม่', 'no-code': 'บัญชีมหาวิทยาลัยนี้ไม่มีรหัสบุคลากร ติดต่อผู้ดูแลระบบ' },
  thaid: { ...COMMON, failed: 'ติดต่อ ThaID ไม่สำเร็จ กรุณาลองใหม่', 'no-code': 'ThaID ไม่ได้ส่งเลขบัตรประชาชนมา กรุณาลองใหม่และอนุญาตให้ส่งข้อมูลนี้' },
};
/** A citizen ID is personal data, so it is never repeated back or logged. */
const unknown = (provider: Provider, id: string) =>
  provider === 'thaid' ? 'เลขบัตรประชาชนของคุณยังไม่มีใน SRU TimeView ติดต่อผู้ดูแลระบบให้เพิ่ม' : `ยังไม่มีรหัสบุคลากร ${id} ใน SRU TimeView แจ้งรหัสนี้กับผู้ดูแลระบบ`;

export async function startSignIn(provider: Provider): Promise<never> {
  const config = oauthConfig(provider);
  if (!config) redirect('/login');
  const { url, pending } = beginSignIn(config);
  await keepPending(provider, pending);
  redirect(url);
}

/** Signs the person in, or returns what to tell them. */
async function signIn(config: OAuthConfig, params: URLSearchParams): Promise<string | null> {
  const { provider } = config;
  const pending = await takePending(provider);
  try {
    const id = await finishSignIn(config, params, pending);
    const result = provider === 'thaid' ? await ssoLogin(citizenHash(id), 'citizen_hash') : await ssoLogin(id);
    if ('token' in result) {
      await setSessionCookie(result.token);
      return null;
    }
    return result.error === 'unknown' ? unknown(provider, id) : 'บัญชีนี้ถูกปิดหรือพ้นวันสิ้นสุดงานแล้ว ติดต่อผู้ดูแลระบบ';
  } catch (e) {
    if (!(e instanceof OAuthError)) console.error(providerName(provider), e);
    else if (e.kind === 'failed' || e.kind === 'no-code') console.error(`${providerName(provider)}:`, e.message);
    return MESSAGES[provider][e instanceof OAuthError ? e.kind : 'failed'];
  }
}

export async function endSignIn(provider: Provider, params: URLSearchParams): Promise<never> {
  const config = oauthConfig(provider);
  if (!config) redirect('/login');
  const problem = await signIn(config, params);
  if (!problem) redirect('/');
  await setLoginError(problem);
  redirect('/login');
}
