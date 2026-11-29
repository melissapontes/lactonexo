import { expect, test } from '@playwright/test';

test('erro numa tela mostra a tela de erro do app, não uma tela branca', async ({ page }) => {
  // Com a marca "quebrar" ativa, a tela da visita lança erro ao trocar o título da página.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e:quebrar') !== '1') return;
    Object.defineProperty(document, 'title', {
      configurable: true,
      get: () => '',
      set: () => {
        if (location.pathname.startsWith('/visitas/')) throw new Error('erro de teste');
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Nova propriedade' }).click();
  await page.getByLabel('Nome da propriedade').fill('Sítio Erro');
  await page.getByRole('button', { name: 'Salvar propriedade' }).click();
  await page.getByRole('link', { name: /Sítio Erro/ }).click();
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nova visita' }).click();
  await expect(page).toHaveURL(/\/visitas\//);

  await page.evaluate(() => sessionStorage.setItem('e2e:quebrar', '1'));
  await page.reload();
  await expect(page.getByTestId('erro-app')).toContainText('Algo deu errado nesta tela');
  // Nenhum detalhe técnico na tela.
  await expect(page.getByTestId('erro-app')).not.toContainText('erro de teste');
  // O erro fica guardado para o relato.
  expect(await page.evaluate(() => localStorage.getItem('lactonexo:erros'))).toContain('erro de teste');

  await page.evaluate(() => sessionStorage.removeItem('e2e:quebrar'));
  await page.getByRole('button', { name: 'Ir para o início' }).click();
  await expect(page.getByRole('link', { name: /Sítio Erro/ })).toBeVisible();
});

test('se o app não carregar, aparece "O app não abriu" com Tentar de novo', async ({ page }) => {
  await page.route(/\/assets\/index-.*\.js/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByText('O app não abriu')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
});
