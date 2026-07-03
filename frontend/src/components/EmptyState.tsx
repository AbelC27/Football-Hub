"use client";

import { LucideIcon } from "lucide-react";
import { ReactNode } from "react";

/**
 * Illustrated empty state. A soft, animated gradient "blob" sits behind a
 * lucide icon, with a title, description, and optional action — used wherever
 * a list or panel has no content to show.
 */
export function EmptyState({
    icon: Icon,
    title,
    description,
    action,
}: {
    icon: LucideIcon;
    title: string;
    description?: string;
    action?: ReactNode;
}) {
    return (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border bg-surface/40 px-6 py-20 text-center">
            <div className="relative mb-6 flex h-28 w-28 items-center justify-center">
                {/* Decorative gradient blobs */}
                <span className="animate-gradient-pan absolute inset-0 rounded-full bg-gradient-to-br from-brand to-accent opacity-20 blur-xl" />
                <span className="absolute inset-3 rounded-full border border-border bg-surface-2" />
                <Icon className="relative h-12 w-12 text-muted" strokeWidth={1.5} />
            </div>
            <h3 className="mb-1.5 text-xl font-bold text-foreground">{title}</h3>
            {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
            {action && <div className="mt-6">{action}</div>}
        </div>
    );
}
