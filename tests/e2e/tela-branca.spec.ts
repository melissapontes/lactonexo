import { expect, test } from '@playwright/test';

test('erro numa tela mostra a tela de erro do app, não uma tela branca', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Propriedades')).toBeVisible();
  // Visita com data inválida faz a tela da visita quebrar ao desenhar.
  await page.evaluate(
    () =>
      new Promise<void>((res) => {
        const r = indexedDB.open('lactonexo');
        r.onsuccess = () => {
          const tx = r.result.transaction('visita', 'readwrite');
          tx.objectStore('visita').put({ id: 'quebrada', propriedade_id: 'p', data: { x: 1 }, atualizado_em: 'x' });
          tx.oncomplete = () => {
            r.result.close();
            res();
          };
        };
      }),
  );
  await page.goto('/visitas/quebrada');
  await expect(page.getByTestId('erro-app')).toContainText('Algo deu errado nesta tela');
  await page.getByRole('button', { name: 'Ir para o início' }).click();
  await expect(page.getByText('Propriedades')).toBeVisible();
});

test('se o app não carregar, aparece "O app não abriu" com Tentar de novo', async ({ page }) => {
  await page.route(/\/assets\/index-.*\.js/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByText('O app não abriu')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
});
