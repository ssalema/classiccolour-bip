import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Box, Button, CircularProgress, IconButton, InputAdornment, TextField, Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Autoplay, Pagination } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/pagination';
import {
  Eye, EyeOff, LockKeyhole, Mail, PackageCheck, ReceiptText, ShieldCheck, Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSiteSettings } from '../../hooks/useSiteSettings';
import { BrandLogo } from '../../components/common/BrandLogo';
import { now } from '../../utils/appTime';
import { getErrorMessage } from '../../utils/errors';
import { brand, fullViewportHeight, iconStroke, onBrand, radius } from '../../theme/theme';

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required')
    .regex(/^\S+$/, 'Email cannot contain spaces'),
  password: z.string().min(1, 'Password is required'),
});

const SLIDES = [
  {
    icon: ReceiptText,
    title: 'Fast counter billing',
    text: 'Numbered A5 bills with custom descriptions and discounts, ready to print or save as PDF.',
  },
  {
    icon: Wallet,
    title: 'Advance & pending tracked',
    text: 'Full, partial and advance payments. Every customer’s balance and credit is always up to date.',
  },
  {
    icon: PackageCheck,
    title: 'Purchases update stock',
    text: 'Supplier purchases add stock and record the latest cost. Low-stock alerts before you run out.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure sign-in',
    text: 'Each person signs in with their own email.',
  },
];

function FeatureCarousel() {
  return (
    <Box
      sx={{
        // Flat teal dots, no gradients.
        '--swiper-pagination-color': brand.tealLight,
        '--swiper-pagination-bullet-inactive-color': onBrand.text,
        '--swiper-pagination-bullet-inactive-opacity': 0.35,
        '--swiper-pagination-bullet-size': '8px',
        '& .swiper': { pb: 5 },
        '& .swiper-pagination': { textAlign: 'left' },
        '& .swiper-pagination-bullet-active': { width: 22, borderRadius: radius.pill },
        '& .swiper-pagination-bullet': { transition: 'width .2s' },
      }}
    >
      <Swiper
        modules={[Autoplay, Pagination]}
        slidesPerView={1}
        spaceBetween={24}
        loop
        autoplay={{ delay: 4500, disableOnInteraction: false, pauseOnMouseEnter: true }}
        pagination={{ clickable: true }}
        a11y={{ enabled: true }}
      >
        {SLIDES.map(({ icon: Icon, title, text }) => (
          <SwiperSlide key={title}>
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', minHeight: 96 }}>
              <Box
                sx={{
                  width: 48,
                  height: 48,
                  flexShrink: 0,
                  borderRadius: radius.lg,
                  bgcolor: brand.teal,
                  color: onBrand.text,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <Icon size={24} strokeWidth={iconStroke.badge} />
              </Box>
              <Box>
                <Typography variant="h6" sx={{ color: onBrand.text, mb: 0.5 }}>
                  {title}
                </Typography>
                <Typography sx={{ color: onBrand.textMuted }}>{text}</Typography>
              </Box>
            </Box>
          </SwiperSlide>
        ))}
      </Swiper>
    </Box>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const { siteName, settings } = useSiteSettings();
  const name = siteName || 'Classic Colour';
  const tagline = settings.tagline || 'Paints · Hardware · Colour Solutions';
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = async (values) => {
    setFormError('');
    try {
      // GuestRoute redirects to the user's first allowed dashboard once signed in.
      await login(values);
    } catch (error) {
      setFormError(getErrorMessage(error, 'Unable to sign in'));
    }
  };

  const copyright = `© ${now().year()} ${name}. All rights reserved.`;

  return (
    <Box
      sx={{
        ...fullViewportHeight,
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: '1.05fr 1fr' },
        bgcolor: { xs: brand.dark, md: 'background.default' },
      }}
    >
      <Box
        component="aside"
        sx={{
          display: { xs: 'none', md: 'flex' },
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 4,
          p: { md: 5, lg: 6 },
          color: onBrand.text,
          bgcolor: brand.dark,
          minWidth: 0,
        }}
      >
        <Box
          sx={{
            bgcolor: 'common.white',
            borderRadius: radius.xl,
            px: 0,
            py: 0.5,
            alignSelf: 'flex-start',
            width: 330,
            height: 84,
            maxWidth: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <BrandLogo height={72} sx={{ width: '100%' }} />
        </Box>

        <Box sx={{ maxWidth: 480, minWidth: 0 }}>
          <Typography variant="h3" sx={{ mb: 1.5 }}>
            {name}
          </Typography>
          <Typography variant="subtitle1" sx={{ color: brand.tealLight, fontWeight: 500, mb: 1 }}>
            {tagline}
          </Typography>
          <Typography sx={{ color: onBrand.textMuted, mb: 5 }}>
            Billing, Purchases and Inventory for the shop, in one place.
          </Typography>
          <FeatureCarousel />
        </Box>

        <Typography variant="body2" sx={{ color: onBrand.textSubtle }}>
          {copyright}
        </Typography>
      </Box>

      <Box
        component="main"
        sx={{
          display: 'grid',
          placeItems: 'center',
          pt: { xs: 'calc(20px + var(--safe-top))', sm: 'calc(32px + var(--safe-top))' },
          pb: { xs: 'calc(20px + var(--safe-bottom))', sm: 'calc(32px + var(--safe-bottom))' },
          pl: { xs: 'calc(20px + var(--safe-left))', sm: 'calc(32px + var(--safe-left))' },
          pr: { xs: 'calc(20px + var(--safe-right))', sm: 'calc(32px + var(--safe-right))' },
        }}
      >
        <Box sx={{ width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <Box
            sx={{
              display: { xs: 'flex', md: 'none' },
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'common.white',
              borderRadius: radius.xl,
              px: 0,
              py: 0.5,
              mb: 3,
              width: 247,
              height: 64,
              maxWidth: '85%',
            }}
          >
            <BrandLogo height={52} sx={{ width: '100%' }} />
          </Box>

          <Box
            sx={{
              width: '100%',
              bgcolor: { xs: 'background.paper', md: 'transparent' },
              borderRadius: { xs: radius.xl, md: 0 },
              p: { xs: 3, md: 0 },
              boxShadow: { xs: `0 24px 48px ${alpha('#000', 0.3)}`, md: 'none' },
            }}
          >
            <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
              Welcome back
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 4 }}>
              Sign in to continue to {name} - ERP
            </Typography>

            {formError && (
              <Alert severity="error" sx={{ mb: 2.5 }} onClose={() => setFormError('')}>
                {formError}
              </Alert>
            )}

            <Box component="form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ display: 'grid', gap: 2.5 }}>
              <TextField
                label="Email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                autoFocus
                size="medium"
                error={Boolean(errors.email)}
                helperText={errors.email?.message}
                {...register('email')}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <Mail size={18} />
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <TextField
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                size="medium"
                error={Boolean(errors.password)}
                helperText={errors.password?.message}
                {...register('password')}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <LockKeyhole size={18} />
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          onClick={() => setShowPassword((s) => !s)}
                          edge="end"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={isSubmitting}
                sx={{ py: 1.4, mt: 0.5 }}
                startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : null}
              >
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </Box>
          </Box>

          <Typography variant="body2" sx={{ display: { xs: 'block', md: 'none' }, mt: 3, textAlign: 'center', color: onBrand.textSubtle }}>
            {copyright}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
