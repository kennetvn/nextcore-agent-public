// Cửa vào của gói bộ nối CSDL: ghép driver thật (mysql2, pg) với csdl.mjs. Tệp này được dựng thành một tệp duy nhất, xem dung.mjs.
import mysql from 'mysql2/promise';
import pg from 'pg';
import { taoBoNoiCsdl } from './csdl.mjs';

export const boNoi = taoBoNoiCsdl({
  taoMysql: (opts) => mysql.createConnection(opts),
  taoPg: (opts) => new pg.Client(opts),
});
