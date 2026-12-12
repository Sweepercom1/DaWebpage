// The site's database (Supabase) for posts and comments. Both values are public by design:
// what visitors can do is decided by the rules in supabase/schema.sql, not by hiding these.
// Leave them empty and the site still works, just without posts and comments.
window.SITE_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
};
