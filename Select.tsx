import { Children, isValidElement, useState, type ReactNode } from "react";
import { Select as Menu } from "radix-ui";
import { ChevronDown, Check } from "lucide-react";
import "./select.css";

type Props = {
  "aria-label": string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
};

// Use a prefix because Radix reserves the empty string for placeholder state.
// Slate's template settings have a real, selectable empty value ("None").
export function Select({
  "aria-label": label,
  value,
  onValueChange,
  children,
}: Props) {
  const [open, setOpen] = useState(false);
  const choices = Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string; children: string }>(child)) return [];
    return [
      {
        value: child.props.value ?? child.props.children,
        name: child.props.children,
      },
    ];
  });
  const current = choices.find((item) => item.value === value) ?? choices[0];
  if (!current) return null;

  return (
    <>
      <Menu.Root
        value={"=" + current.value}
        open={open}
        onOpenChange={setOpen}
        onValueChange={(key) => onValueChange(key.slice(1))}
      >
        <Menu.Trigger
          className="slate-select"
          aria-label={label}
          title={current.name}
        >
          <Menu.Value>{current.name}</Menu.Value>
          <Menu.Icon asChild>
            <ChevronDown aria-hidden />
          </Menu.Icon>
        </Menu.Trigger>
        {/* Avoid mounting thousands of dormant options for large vaults. */}
        {(open || choices.length <= 64) && (
          <Menu.Portal>
            <Menu.Content
              aria-label={label}
              position="popper"
              sideOffset={5}
              align="end"
              collisionPadding={10}
              className="slate-options"
            >
              <Menu.Viewport className="slate-option-list">
                {choices.map(({ value, name }) => (
                  <Menu.Item
                    key={value}
                    value={"=" + value}
                    textValue={name}
                    title={name}
                    className="slate-option"
                  >
                    <Menu.ItemText>{name}</Menu.ItemText>
                    <Menu.ItemIndicator>
                      <Check aria-hidden />
                    </Menu.ItemIndicator>
                  </Menu.Item>
                ))}
              </Menu.Viewport>
            </Menu.Content>
          </Menu.Portal>
        )}
      </Menu.Root>
    </>
  );
}
