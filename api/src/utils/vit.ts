import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { VITPayload, IdType, TrustLevel } from '../types';

export interface VITParams {
  identity_id: string;
  full_name: string;
  /** holder: the person chose it. platform: a platform-run verification. none: leave the name out. */
  name_sharing: 'holder' | 'platform' | 'none';
  nationality: string;
  id_type: IdType;
  verification_level: number;
  trust_score: number;
  trust_level: TrustLevel;
  aml_clear: boolean;
  is_pep: boolean;
  platforms_verified_on: string[];
  flags: string[];
  /** The platform this token is for. Goes in `aud`, so a token handed to one platform cannot log into another. */
  audience?: string;
}

export function generateVIT(params: VITParams): { token: string; payload: VITPayload } {
  const privateKey = (process.env.VIT_PRIVATE_KEY ?? '').replace(/\\n/g, '\n');

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  const payload: VITPayload = {
    vit: `av_vit_${uuidv4().replace(/-/g, '')}`,
    verified: params.verification_level >= 1,
    level: params.verification_level,
    ...(params.name_sharing === 'none' ? {} : { name: params.full_name, name_consent: params.name_sharing }),
    nationality: params.nationality,
    id_type: params.id_type,
    verification_method: params.verification_level >= 2 ? 'biometric' : 'phone',
    // Claims platforms such as Nech rely on: a coarse level, the country, and which checks were done.
    verification_level: params.verification_level >= 3 ? 'enhanced' : params.verification_level >= 2 ? 'standard' : 'basic',
    country_code: (params.nationality ?? '').toUpperCase().slice(0, 2).padEnd(2, 'X'),
    id_types_verified: params.verification_level >= 2 ? ['id_upload', 'face_scan'] : ['phone'],
    trust_score: params.trust_score,
    trust_level: params.trust_level,
    issued_at: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    platforms_verified_on: params.platforms_verified_on,
    flags: params.flags,
    aml_clear: params.aml_clear,
    is_pep: params.is_pep,
    kyb_linked: null
  };

  const token = jwt.sign(payload, privateKey, {
    algorithm: 'RS256',
    expiresIn: '365d',
    // afriverify.sankofaapp.com is the permanent issuer going forward: it's
    // the owned production domain, not a product codename - unlike
    // "OrbitVerify" and "VerifyAfrica" before it, there's no reason for this
    // one to ever need to change again.
    issuer: 'afriverify.sankofaapp.com',
    subject: params.identity_id,
    jwtid: uuidv4(),
    ...(params.audience ? { audience: params.audience } : {}),
    keyid: 'afriverify-vit-v1'
  });

  return { token, payload };
}

export function verifyVIT(token: string): VITPayload {
  const publicKey = (process.env.VIT_PUBLIC_KEY ?? '').replace(/\\n/g, '\n');
  // Accept legacy issuers during each rename's 365-day transition window - a
  // VIT's TTL is 365 days, so once that window closes every token minted
  // under the old issuer has expired and it's safe to drop from this list.
  // orbitverify.africa -> verifyafrica.com: safe to drop after 2027-07-15.
  // verifyafrica.com -> afriverify.sankofaapp.com: safe to drop after 2027-09-05.
  return jwt.verify(token, publicKey, {
    algorithms: ['RS256'],
    issuer: ['afriverify.sankofaapp.com', 'verifyafrica.com', 'orbitverify.africa']
  }) as VITPayload;
}
