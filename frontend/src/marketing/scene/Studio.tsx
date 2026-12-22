/** The plain studio wall behind the model restaurant, by day and in the evening. */
export default function Studio({ night }: { night: boolean }) {
  return (
    <div aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_58%_30%,#f7ede1,#ecdccb_58%,#dcc5b0)]" />
      <div
        className={`absolute inset-0 bg-[radial-gradient(120%_90%_at_58%_32%,#5d4358,#3f2c3f_58%,#281a2a)] transition-opacity duration-1000 ${night ? '' : 'opacity-0'}`}
      />
    </div>
  );
}
