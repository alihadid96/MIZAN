import { router, type Href } from 'expo-router';
import React from 'react';
import { useT } from '../../i18n';
import { useSession } from '../../state/session';
import { Button, Card, ListItem, Screen, T, type IconName } from '../../ui/components';
import { space } from '../../ui/theme';

export default function More() {
  const t = useT();
  const items: { icon: IconName; title: string; href: Href }[] = [
    { icon: 'target', title: t('budgets'), href: '/budgets' },
    { icon: 'archive', title: t('savings'), href: '/savings' },
    { icon: 'users', title: t('debts'), href: '/debts' },
    { icon: 'refresh-cw', title: t('recurring'), href: '/recurring' },
    { icon: 'tag', title: t('categories'), href: '/categories' },
    { icon: 'trending-up', title: t('rates'), href: '/rates' },
  ];
  const sys: { icon: IconName; title: string; href: Href }[] = [
    { icon: 'save', title: t('backup'), href: '/backup' },
    { icon: 'file-text', title: t('export'), href: '/export' },
    { icon: 'settings', title: t('settings'), href: '/settings' },
    { icon: 'clock', title: t('auditLog'), href: '/audit' },
  ];
  return (
    <Screen>
      <Card>{items.map((i) => <ListItem key={i.title} icon={i.icon} title={i.title} onPress={() => router.push(i.href)} />)}</Card>
      <Card>{sys.map((i) => <ListItem key={i.title} icon={i.icon} title={i.title} onPress={() => router.push(i.href)} />)}</Card>
      <Card>
        <T weight="700">{t('privacy')}</T>
        <T muted size={13} style={{ marginTop: 4 }}>{t('privacyBody')}</T>
      </Card>
      <Button title={t('lockNow')} icon="lock" variant="secondary" onPress={() => useSession.getState().lock()} style={{ marginTop: space.sm }} />
    </Screen>
  );
}
