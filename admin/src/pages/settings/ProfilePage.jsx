import { PageHeader } from '../../components/common/PageHeader';
import { ProfileSettings } from './ProfileSettings';

export default function ProfilePage() {
  return (
    <>
      <PageHeader title="Profile and security" subtitle="Manage your profile photo, name, email and password." />
      <ProfileSettings />
    </>
  );
}
