'use strict';

require('dotenv').config();
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { addUser, ready } = require('./database');

async function main() {
  const email = process.argv[2];
  const role = process.argv[3] === 'admin' ? 'admin' : 'user';
  if (!email) throw new Error('Uso: npm run create-user -- email@exemplo.com [admin]');
  await ready;
  const prompt = readline.createInterface({ input: stdin, output: stdout });
  const password = await prompt.question('Senha (mínimo 12 caracteres): ');
  prompt.close();
  await addUser(email, password, role);
  console.log(`Conta ${role} criada para ${email}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
