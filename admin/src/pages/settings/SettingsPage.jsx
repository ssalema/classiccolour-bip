import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Box, Tab, Tabs } from '@mui/material';
import { Building2, Image, ReceiptText, Users } from 'lucide-react';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { P } from '../../config/permissions';
import { usePermission } from '../../hooks/usePermission';
import { getErrorMessage } from '../../utils/errors';
import { PageHeader } from '../../components/common/PageHeader';
import { SettingsFormSkeleton } from '../../components/common/Skeletons';
import { ErrorState } from '../../components/common/TableStates';
import { BusinessSettings } from './BusinessSettings';
import { BrandingSettings } from './BrandingSettings';
import { BillingPrintSettings } from './BillingPrintSettings';
import { UsersSettings } from './UsersSettings';

const TABS = [
  { value: 'business', label: 'Business', icon: Building2, perm: P.SETTINGS_MANAGE, component: BusinessSettings, needsSettings: true },
  { value: 'branding', label: 'Branding', icon: Image, perm: P.SETTINGS_MANAGE, component: BrandingSettings, needsSettings: true },
  { value: 'billing', label: 'Billing & Print', icon: ReceiptText, perm: P.SETTINGS_MANAGE, component: BillingPrintSettings, needsSettings: true },
  { value: 'users', label: 'Users', icon: Users, perm: P.USERS_MANAGE, component: UsersSettings },
];

export default function SettingsPage() {
  const { can } = usePermission();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = TABS.filter((t) => can(t.perm));
  const current = tabs.find((t) => t.value === searchParams.get('tab')) ?? tabs[0];

  const settingsQuery = useQuery({
    queryKey: queryKeys.privateSettings,
    queryFn: () => settingsApi.get().then((r) => r.data),
    enabled: can(P.SETTINGS_MANAGE),
  });

  const selectTab = (value) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', value);
        return next;
      },
      { replace: true },
    );

  const Content = current?.component;

  let body = null;
  if (current?.needsSettings) {
    if (settingsQuery.isLoading) body = <SettingsFormSkeleton />;
    else if (settingsQuery.isError) body = <ErrorState message={getErrorMessage(settingsQuery.error)} onRetry={settingsQuery.refetch} />;
    else body = <Content settings={settingsQuery.data} />;
  } else if (Content) {
    body = <Content />;
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Business details, branding, bill printing and users." />
      {tabs.length > 1 && (
        <Box sx={{ borderBottom: 1, borderColor: 'divider', mt: { xs: -1, sm: -1.5 }, mb: { xs: 2, sm: 3 } }}>
          <Tabs
            value={current?.value ?? false}
            onChange={(_, v) => selectTab(v)}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            textColor="primary"
            indicatorColor="secondary"
            aria-label="Settings sections"
          >
            {tabs.map(({ value, label, icon: Icon }) => (
              <Tab key={value} value={value} label={label} icon={<Icon size={18} />} iconPosition="start" sx={{ minHeight: 48, fontWeight: 600 }} />
            ))}
          </Tabs>
        </Box>
      )}
      {body}
    </>
  );
}
