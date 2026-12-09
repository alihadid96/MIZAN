import React from 'react';
import { FlatList, View } from 'react-native';
import { listAudit } from '../core/engine';
import { useT } from '../i18n';
import { useDbQuery } from '../state/session';
import { Empty, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

export default function Audit() {
  const t = useT();
  const c = useColors();
  const q = useDbQuery(['audit'], (db) => listAudit(db, 500));
  return (
    <FlatList
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={{ padding: space.lg }}
      data={q.data ?? []}
      keyExtractor={(x) => String(x.id)}
      ListEmptyComponent={<Empty text={t('auditLog')} />}
      renderItem={({ item }) => (
        <View style={{ backgroundColor: c.card, borderRadius: 10, padding: space.md, marginBottom: 6 }}>
          <T weight="600">{item.action} · {item.entity}</T>
          <T size={12} muted>{item.at.replace('T', ' ').slice(0, 19)}</T>
        </View>
      )}
    />
  );
}
