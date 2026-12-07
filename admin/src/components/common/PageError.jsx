import { Box, Button, Card } from '@mui/material';
import { Link as RouterLink } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from './PageHeader';
import { ErrorState } from './TableStates';
import { getErrorMessage } from '../../utils/errors';

/** Load error for detail/editor pages: keeps the header, offers Try again (not for 404) and a link back. */
export function PageError({ title, breadcrumbs, error, fallbackMessage, onRetry, backTo, backLabel }) {
  const notFound = error?.response?.status === 404;
  return (
    <>
      <PageHeader title={title} breadcrumbs={breadcrumbs} />
      <Card>
        <ErrorState
          title={notFound ? 'Not found' : undefined}
          message={getErrorMessage(error, fallbackMessage)}
          onRetry={notFound ? undefined : onRetry}
        />
        {backTo && (
          <Box sx={{ textAlign: 'center', pb: 4, mt: -2 }}>
            <Button component={RouterLink} to={backTo} variant={notFound ? 'contained' : 'text'} startIcon={<ArrowLeft size={18} />}>
              {backLabel}
            </Button>
          </Box>
        )}
      </Card>
    </>
  );
}
