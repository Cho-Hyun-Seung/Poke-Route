/* global db */
/* eslint-disable @typescript-eslint/no-require-imports -- mongosh loads Node built-ins via require. */
// Runs once on an empty volume in the official mongo image's mongosh.
const uri = new URL(require('fs').readFileSync('/run/secrets/mongo_uri', 'utf8').trim());
const database = uri.pathname.slice(1);
db.getSiblingDB(database).createUser({
  user: decodeURIComponent(uri.username),
  pwd: decodeURIComponent(uri.password),
  roles: [{ role: 'readWrite', db: database }],
});
