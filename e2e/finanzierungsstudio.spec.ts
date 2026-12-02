import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('Finanzierungsstudio E2E & Accessibility', () => {
  test('walks through all main views and verifies reference calculations', async ({ page }) => {
    await page.goto('/');

    // 01 / Übersicht
    await expect(page.getByRole('heading', { name: 'Finanzierungsübersicht' })).toBeVisible();
    await expect(page.getByText('802,50 €')).toBeVisible();

    // Project switch via dropdown
    await page.getByLabel('Finanzierungsprojekt auswählen').selectOption('demo-fahrzeug');
    await expect(page.getByText('572,70 €').first()).toBeVisible();
    await page.getByLabel('Finanzierungsprojekt auswählen').selectOption('demo-eigenheim');
    await expect(page.getByText('802,50 €')).toBeVisible();

    // Global Stichtag update
    const dateInput = page.getByLabel('Datum:');
    await dateInput.fill('2034-05-31');
    await expect(page.getByText('122.535 €')).toBeVisible();

    // 02 / Darlehen + Tilgungspläne
    await page.getByRole('button', { name: 'Darlehen', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Darlehen verwalten' })).toBeVisible();
    await page.getByRole('button', { name: 'Tilgungspläne' }).click();
    await expect(page.getByRole('button', { name: 'CSV herunterladen' })).toBeVisible();

    // 03 / Anschlussfinanzierung
    await page.getByRole('button', { name: 'Anschlussfinanzierung', exact: true }).click();
    await expect(page.getByRole('heading', { name: /verlängern oder ablösen/i })).toBeVisible();
    await page.getByLabel('Neuer Sollzins (%)').fill('4.5');
    await expect(page.getByText('Ratenaufteilung am Anschlussdatum')).toBeVisible();

    // 04 / Szenarien & Zinsrisiko
    await page.getByRole('button', { name: 'Szenarien', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Szenarien und Zinsrisiko' })).toBeVisible();
    await page.getByRole('button', { name: 'Zinsrisiko-Matrix & Heatmap' }).click();
    await expect(page.getByText('Zinsrisiko-Heatmap')).toBeVisible();

    // 05 / Zielplanung & Liquidität
    await page.getByRole('button', { name: 'Zielplanung', exact: true }).click();
    await expect(page.getByText('Kapitalbedarf nach Anschlusszins')).toBeVisible();
    await page.getByRole('button', { name: 'Liquidität & Anlage' }).click();
    await expect(page.getByText('Break-even Anlagerendite (vor Steuern)')).toBeVisible();

    // Import / Export & Einstellungen (Dark Mode + user-controlled storage protection)
    await page.getByRole('button', { name: 'Import / Export', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Import, Export & Berichte' })).toBeVisible();
    await expect(page.getByText('Direktes Speichern in lokale Datei')).toBeVisible();

    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await expect(page.getByText('Browser-Speicherschutz')).toBeVisible();
    await page.getByRole('button', { name: 'Dunkel', exact: true }).first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Verify persistence across full page reload (active tab, dark theme, and Stichtag)
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Einstellungen & Datenschutz' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Übersicht', exact: true }).click();
    await expect(page.getByLabel('Datum:')).toHaveValue('2034-05-31');
  });

  test('passes WCAG 2.2 AA accessibility audit on main app and methodology page', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Finanzierungsübersicht' })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);

    await page.goto('/rechenweg/');
    await expect(
      page.getByRole('heading', { name: 'Rechenweg & Finanzmathematische Methodik' })
    ).toBeVisible();
    const methodResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(methodResults.violations).toEqual([]);
  });
});
