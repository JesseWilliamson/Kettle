// The sign-in page. It is always dark and has a look of its own, so its
// colours are here and not among the app's.
import { Logo } from "@/components/logo";
import { SignInForm } from "./sign-in-form";

export const SignIn = ({ failed }: { failed?: boolean }) => (
  <main
    data-theme="dark"
    className="grid min-h-dvh grid-cols-[1.07fr_1fr] bg-[#151517] text-[15px]/[1.55] text-[#f6f4ef] [color-scheme:dark] [font-feature-settings:normal] max-[820px]:mx-auto max-[820px]:flex max-[820px]:max-w-[444px] max-[820px]:flex-col max-[820px]:justify-center max-[820px]:px-6 max-[820px]:py-[clamp(28px,6vh,64px)]"
  >
    <div className="relative isolate flex flex-col overflow-hidden border-r border-[#ffffff12] bg-[radial-gradient(ellipse_at_45%_80%,#45271f80,transparent_60%)] bg-[#201e1e] px-[clamp(36px,5.7vw,108px)] py-[clamp(32px,5vh,64px)] before:absolute before:inset-0 before:-z-1 before:bg-[radial-gradient(#fbc1a52e_.7px,transparent_.9px)] before:bg-size-[18px_18px] before:mask-[linear-gradient(transparent_18%,black_90%)] max-[820px]:mb-9 max-[820px]:border-0 max-[820px]:bg-none max-[820px]:bg-transparent max-[820px]:p-0 max-[820px]:before:hidden">
      <header className="flex items-center gap-[11px] text-[21px] font-[620] tracking-[-.85px] max-[820px]:text-[19px]">
        <Logo className="size-[39px] stroke-[#80a5ff] [stroke-width:7.2] max-[820px]:size-[34px]" />
        Fillament
      </header>
      <div className="m-auto w-full max-w-[630px] self-center pt-10 max-[820px]:hidden">
        <p className="font-[Georgia,'Times_New_Roman',serif] text-[clamp(48px,5.5vw,92px)]/[1.01] tracking-[-.051em] text-balance">
          A notebook for
          <br />
          <em className="text-[#ff9875]">connected ideas.</em>
        </p>
        <p className="mt-6 max-w-[39ch] text-[clamp(15px,1.18vw,18px)] leading-[1.65] text-pretty text-[#c2bdb9]">
          Write in Markdown, follow links between notes and turn what you learn into flashcards.
        </p>
        <img
          src="/images/book.svg"
          alt=""
          className="-mx-[4%] mt-[clamp(30px,6vh,72px)] block max-h-[43vh] w-[108%] max-w-none"
        />
      </div>
    </div>
    <section
      className="grid place-items-center px-[clamp(26px,5vw,80px)] py-11 max-[820px]:block max-[820px]:p-0"
      aria-labelledby="title"
    >
      <SignInForm failed={failed} />
    </section>
  </main>
);
