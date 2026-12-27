import React from 'react';
import { Plus, User as UserIcon } from 'lucide-react';
import { StoryGroup, User } from '../types';

interface StoriesBarProps {
  stories: StoryGroup[];
  currentUser?: User | null;
  onOpenStory: (index: number) => void;
  onAddStory: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentUser,
  onOpenStory,
  onAddStory,
}) => {
  const validStories = Array.isArray(stories)
    ? stories.filter((group) => group && Array.isArray(group.slides) && group.slides.length > 0)
    : [];

  const currentUserId = currentUser?.id?.trim();
  const currentUsername = currentUser?.username?.trim().toLowerCase();

  // Locate current user's own active story group (if any)
  const ownStoryEntry = validStories.find((group) => {
    if (currentUserId && group.userId === currentUserId) return true;
    if (currentUsername && group.username?.toLowerCase() === currentUsername) return true;
    if (group.username === 'Your Story') return true;
    return false;
  });

  const ownStoryOriginalIndex = ownStoryEntry ? stories.indexOf(ownStoryEntry) : -1;

  // Remaining creators with active 24h stories (exclude current user's own group so it isn't duplicated)
  const otherStories = validStories
    .filter((group) => group !== ownStoryEntry)
    .map((group) => ({
      group,
      originalIndex: stories.indexOf(group),
    }))
    .filter(({ originalIndex }) => originalIndex >= 0);

  const ownAvatarUrl = currentUser?.avatar?.trim() || '';

  return (
    <section
      id="home-stories-bar"
      aria-label="Stories"
      className="w-full bg-white dark:bg-neutral-950 border-b border-neutral-200/80 dark:border-neutral-800/80 px-3 py-2.5 overflow-x-auto no-scrollbar select-none"
    >
      <div className="flex items-start gap-3.5 min-w-max">
        {/* First item: "Your story" with + badge */}
        <div className="flex flex-col items-center gap-1.5 w-[68px] shrink-0">
          <div className="relative">
            <button
              id="stories-your-story-btn"
              type="button"
              onClick={() => {
                if (ownStoryEntry && ownStoryOriginalIndex >= 0) {
                  onOpenStory(ownStoryOriginalIndex);
                } else {
                  onAddStory();
                }
              }}
              aria-label={ownStoryEntry ? 'View your story' : 'Add your story'}
              className={`w-[64px] h-[64px] rounded-full p-[2.5px] transition active:scale-95 cursor-pointer flex items-center justify-center ${
                ownStoryEntry
                  ? ownStoryEntry.hasUnseen
                    ? 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 shadow-sm'
                    : 'bg-neutral-300 dark:bg-neutral-700'
                  : 'bg-neutral-200/90 dark:bg-neutral-800'
              }`}
            >
              <div className="w-full h-full rounded-full p-[2px] bg-white dark:bg-neutral-950 flex items-center justify-center overflow-hidden">
                {ownAvatarUrl ? (
                  <img
                    src={ownAvatarUrl}
                    alt="Your story"
                    className="w-full h-full rounded-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-500 dark:text-neutral-400">
                    <UserIcon className="w-6 h-6" />
                  </div>
                )}
              </div>
            </button>

            <button
              id="stories-add-story-badge-btn"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddStory();
              }}
              aria-label="Create new story"
              title="Add to your story"
              className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 text-white border-2 border-white dark:border-neutral-950 flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
            </button>
          </div>

          <span className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300 truncate max-w-[68px] text-center leading-tight">
            Your story
          </span>
        </div>

        {/* Active 24h stories from real creators */}
        {otherStories.map(({ group, originalIndex }) => {
          const displayName = group.username || 'Creator';
          const avatarUrl = (group.avatar || group.userAvatar || '').trim();
          const hasUnseen = Boolean(group.hasUnseen);

          return (
            <button
              key={group.id}
              id={`story-ring-${group.id}`}
              type="button"
              onClick={() => onOpenStory(originalIndex)}
              aria-label={`View ${displayName}'s story`}
              className="flex flex-col items-center gap-1.5 w-[68px] shrink-0 group cursor-pointer active:scale-95 transition"
            >
              <div
                className={`w-[64px] h-[64px] rounded-full p-[2.5px] flex items-center justify-center ${
                  hasUnseen
                    ? 'bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 shadow-sm'
                    : 'bg-neutral-300 dark:bg-neutral-700'
                }`}
              >
                <div className="w-full h-full rounded-full p-[2px] bg-white dark:bg-neutral-950 flex items-center justify-center overflow-hidden">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      className="w-full h-full rounded-full object-cover group-hover:scale-105 transition-transform duration-200"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-500 dark:text-neutral-400">
                      <UserIcon className="w-6 h-6" />
                    </div>
                  )}
                </div>
              </div>

              <span
                className={`text-[11px] truncate max-w-[68px] text-center leading-tight ${
                  hasUnseen
                    ? 'font-semibold text-neutral-900 dark:text-white'
                    : 'font-medium text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {displayName}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
