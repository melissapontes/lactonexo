import type { Page } from '@playwright/test';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_EXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Escolhe uma data (AAAA-MM-DD) pelo calendário do app. */
export async function escolherData(page: Page, rotulo: string, data: string) {
  const [a, m, d] = data.split('-').map(Number);
  await page.getByRole('button', { name: rotulo }).click();
  const cal = page.getByTestId('calendario');
  await cal.getByTestId('cal-titulo').click();
  for (let i = 0; i < 50; i++) {
    const ano = Number((await cal.getByTestId('cal-titulo').innerText()).replace(/\D/g, ''));
    if (ano === a) break;
    await cal.getByRole('button', { name: ano < a ? 'Próximo ano' : 'Ano anterior' }).click();
  }
  await cal.getByRole('button', { name: MESES[m - 1], exact: true }).click();
  await cal.getByRole('button', { name: `${d} de ${MESES_EXT[m - 1]} de ${a}`, exact: true }).click();
  await cal.getByRole('button', { name: 'Usar esta data' }).click();
}
