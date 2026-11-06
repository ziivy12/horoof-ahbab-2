// Usage: ADMIN_PASSWORD='...' npm run admin:hash
// The password is read from the environment so it stays out of shell history and process lists.
import {hashPassword} from '../server/security';

const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 12) {
  console.error('Set ADMIN_PASSWORD to at least 12 characters.');
  process.exit(1);
}
console.log(await hashPassword(password));
