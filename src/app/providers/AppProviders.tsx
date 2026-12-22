import React from 'react';
import { MotionConfig } from 'motion/react';
import { AuthProvider } from '../../context/AuthContext';
import { ThemeProvider } from '../../context/ThemeContext';
import { PrivacyProvider } from '../../context/PrivacyContext';

interface AppProvidersProps {
  children: React.ReactNode;
}

export const AppProviders: React.FC<AppProvidersProps> = ({ children }) => {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <PrivacyProvider>
          <AuthProvider>{children}</AuthProvider>
        </PrivacyProvider>
      </ThemeProvider>
    </MotionConfig>
  );
};
