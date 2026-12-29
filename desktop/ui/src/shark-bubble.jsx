import { cn } from '@sharkord/ui';
import { MessageCircle } from 'lucide-react';

const SHARK = 'url(shark.png) center / contain no-repeat';

// the bubble of the direct messages with the shark of the app in it, in one colour
export const SharkBubble = ({ className }) => (
  <span className={cn('relative block size-8', className)}>
    <MessageCircle className="size-full" strokeWidth={1.5} />
    <span
      className="absolute inset-[24%] bg-current"
      style={{ mask: SHARK, WebkitMask: SHARK }}
    />
  </span>
);
