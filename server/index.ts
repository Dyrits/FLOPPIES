import { startNode } from './node.ts';

const { METRON_TOKEN, METRON_USERNAME, METRON_PASSWORD, GCD_USERNAME, GCD_PASSWORD, PORT = '4747', HOST = '127.0.0.1', DATA_DIR = 'data' } = process.env;
const app = startNode({ data: DATA_DIR, metron: { token: METRON_TOKEN, username: METRON_USERNAME, password: METRON_PASSWORD }, gcd: { username: GCD_USERNAME, password: GCD_PASSWORD } });
app.listen(Number(PORT), HOST, (error) => {
  if (error) throw error;
  console.log(`Floppies is at http://localhost:${PORT}`);
});
