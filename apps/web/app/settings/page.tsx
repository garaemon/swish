import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Nav } from '@/app/_components/nav';
import { getSessionUser } from '@/lib/auth/session';
import { getServerEnv } from '@/lib/env';
import { toAiSettingsDto, toTokenSummaryDto } from '@/lib/http/dto';
import { createSessionRepositories } from '@/lib/repositories';
import { AiSettingsForm } from './_components/ai-settings-form';
import { TokenList, type TokenRow } from './_components/token-list';

export const metadata: Metadata = {
  title: 'Settings — Swish',
};

export default async function SettingsPage(): Promise<React.JSX.Element> {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }

  const { personalAccessTokens, userSettings } = await createSessionRepositories();
  const [storedSettings, storedTokens] = await Promise.all([
    userSettings.loadSettings(user.userId),
    personalAccessTokens.listTokens(user.userId),
  ]);

  const settings = toAiSettingsDto(storedSettings);

  const tokens: TokenRow[] = storedTokens.map(toTokenSummaryDto);

  const serverEnv = getServerEnv();
  const apiUrl = serverEnv.NEXT_PUBLIC_APP_URL;
  const shortcutTemplateUrl = serverEnv.NEXT_PUBLIC_IOS_SHORTCUT_TEMPLATE_URL;

  return (
    <>
      <Nav />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-12 px-6 py-12">
        <header>
          <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Signed in as {user.email}
          </p>
        </header>

        <section>
          <h2 className="mb-3 text-xl font-medium">AI</h2>
          <AiSettingsForm initial={settings} />
        </section>

        <section>
          <h2 className="mb-3 text-xl font-medium">Personal access tokens</h2>
          <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
            Issue a token to authenticate the CLI, the bookmarklet, or an iOS Shortcut.
            Tokens are shown once — store them in a password manager.
          </p>
          <TokenList
            initial={tokens}
            apiUrl={apiUrl}
            shortcutTemplateUrl={shortcutTemplateUrl}
          />
        </section>

      </main>
    </>
  );
}
