import { Button } from '@sharkord/ui';
import { Component } from 'react';
import { useTranslation } from 'react-i18next';

const Broken = ({ onRetry }) => {
  const { t } = useTranslation();

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      {t('partBroken')}
      <Button variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
};

// a part of a plugin that cannot be shown does not take the whole app with it
export class Boundary extends Component {
  state = { isBroken: false };

  static getDerivedStateFromError() {
    return { isBroken: true };
  }

  render() {
    const { isSilent, children } = this.props;

    if (!this.state.isBroken) {
      return children;
    }

    return isSilent ? null : <Broken onRetry={() => this.setState({ isBroken: false })} />;
  }
}
