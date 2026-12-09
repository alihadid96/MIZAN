import { Feather } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import React from 'react';
import { useT } from '../../i18n';
import { useColors } from '../../ui/theme';

export default function TabsLayout() {
  const t = useT();
  const c = useColors();
  const icon = (name: React.ComponentProps<typeof Feather>['name']) =>
    function TabIcon({ color, size }: { color: import("react-native").ColorValue; size: number }) {
      return <Feather name={name} color={color as string} size={size} />;
    };
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border },
        headerStyle: { backgroundColor: c.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800', color: c.text },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabHome'), headerTitle: t('appName'), tabBarIcon: icon('home') }} />
      <Tabs.Screen name="transactions" options={{ title: t('tabTransactions'), tabBarIcon: icon('list') }} />
      <Tabs.Screen name="wallets" options={{ title: t('tabWallets'), tabBarIcon: icon('credit-card') }} />
      <Tabs.Screen name="reports" options={{ title: t('tabReports'), tabBarIcon: icon('pie-chart') }} />
      <Tabs.Screen name="more" options={{ title: t('tabMore'), tabBarIcon: icon('grid') }} />
    </Tabs>
  );
}
