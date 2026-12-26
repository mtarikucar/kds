/**
 * The parts of an App Store upload that Xcode does not do for us.
 *
 *   node scripts/app-store.mjs certificate <request.csr> <certificate.cer>   prints its id
 *   node scripts/app-store.mjs processed <app id> <build number>             waits for Apple
 *   node scripts/app-store.mjs revoke <certificate id>
 *
 * Needs APPSTORE_KEY_P8 (the key itself), APPSTORE_KEY_ID and APPSTORE_ISSUER_ID.
 */
import { sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const { APPSTORE_KEY_P8, APPSTORE_KEY_ID, APPSTORE_ISSUER_ID } = process.env;

function token() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const text = `${part({ alg: 'ES256', kid: APPSTORE_KEY_ID, typ: 'JWT' })}.${part({
    iss: APPSTORE_ISSUER_ID,
    iat: now,
    exp: now + 600,
    aud: 'appstoreconnect-v1',
  })}`;
  const signature = sign('sha256', Buffer.from(text), { key: APPSTORE_KEY_P8, dsaEncoding: 'ieee-p1363' });
  return `${text}.${signature.toString('base64url')}`;
}

async function apple(method, path, body) {
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const commands = {
  async certificate(request, file) {
    const { data } = await apple('POST', 'certificates', {
      data: {
        type: 'certificates',
        attributes: { certificateType: 'DISTRIBUTION', csrContent: readFileSync(request, 'utf8') },
      },
    });
    writeFileSync(file, Buffer.from(data.attributes.certificateContent, 'base64'));
    console.log(data.id);
  },

  async processed(app, build) {
    const query = `builds?filter[app]=${app}&filter[version]=${build}&fields[builds]=processingState`;
    for (let minute = 0; minute < 25; minute += 1) {
      const { data } = await apple('GET', query);
      const state = data[0]?.attributes.processingState ?? 'not listed yet';
      console.log(`Build ${build}: ${state}`);
      if (state === 'VALID') return;
      if (state === 'INVALID' || state === 'FAILED') throw new Error('Apple refused the build');
      await sleep(60_000);
    }
    throw new Error('Apple is still working on the build after 25 minutes');
  },

  async revoke(id) {
    await apple('DELETE', `certificates/${id}`);
  },
};

const [command, ...args] = process.argv.slice(2);
await commands[command](...args);
