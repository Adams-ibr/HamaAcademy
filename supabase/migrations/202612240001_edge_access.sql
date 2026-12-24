begin;

-- Fresh hosted projects do not automatically grant API roles access to new
-- tables. The Edge Function authenticates callers before using service_role.
alter table public.learning_path_courses enable row level security;
grant select, insert, update, delete on
  public.profiles, public.categories, public.courses, public.course_sections,
  public.lessons, public.course_objectives, public.course_requirements,
  public.course_faqs, public.reviews, public.certificates, public.enrollments,
  public.assessments, public.assessment_questions, public.assessment_attempts,
  public.assignments, public.submissions, public.conversations,
  public.conversation_participants, public.messages, public.notifications,
  public.discussions, public.discussion_answers, public.announcements,
  public.wishlist, public.cart_items, public.orders, public.order_items,
  public.learning_paths, public.learning_path_courses, public.blog_posts,
  public.testimonials, public.plans, public.user_preferences,
  public.user_sessions, public.platform_settings
to service_role;

commit;
