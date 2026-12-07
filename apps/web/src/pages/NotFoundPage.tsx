import { useNavigate } from 'react-router';
import { Body1, Button } from '@fluentui/react-components';
import { Page } from '../components/common/Page';
import { PageHeader } from '../components/common/PageHeader';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Page>
      <PageHeader title="Page not found" />
      <Body1 as="p">The page you requested does not exist or has been moved.</Body1>
      <Button appearance="primary" onClick={() => void navigate('/')}>
        Go to Overview
      </Button>
    </Page>
  );
}
