"use client";

import { useEffect } from "react";
import { App, Modal } from "antd";
import { Dialog as MobileDialog, unstableSetRender } from "antd-mobile";
import { createRoot, type Root } from "react-dom/client";

// antd-mobile v5 默认用 ReactDOM.render 渲染命令式弹窗，React 19 下会失效。
// 按官方兼容说明换成 createRoot，手机端的对话框才能正常出现。
// 按容器复用 Root，避免重复 createRoot；容器被回收时条目也会自动释放。
const reactRoots = new WeakMap<Element | DocumentFragment, Root>();

unstableSetRender((node, container) => {
  const root = reactRoots.get(container) ?? createRoot(container);
  reactRoots.set(container, root);
  root.render(node);
  return async () => {
    // 延后一拍再卸载，避免在 React 提交过程中销毁 Root。
    await new Promise((resolve) => setTimeout(resolve, 0));
    root.unmount();
    reactRoots.delete(container);
  };
});

type ModalApi = ReturnType<typeof App.useApp>["modal"];

// App.useApp() 的 modal 能拿到 ConfigProvider 的主题；
// 在组件外调用时通过这个模块级引用拿到同一个实例。
let modalApi: ModalApi | null = null;

/** 挂在应用根部，把带 ConfigProvider 主题的 modal 暴露给模块级命令式调用。 */
export function DialogHost() {
  const { modal } = App.useApp();

  useEffect(() => {
    modalApi = modal;
    return () => {
      if (modalApi === modal) modalApi = null;
    };
  }, [modal]);

  return null;
}

/** 按视口宽度区分手机与桌面，决定使用哪套弹窗组件。 */
function isMobile() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches
  );
}

/** 手机用 antd-mobile 底部弹窗，电脑用 antd v6 居中对话框。 */
export function confirmDialog({
  title,
  content,
  confirmText = "确定",
  cancelText = "取消",
  danger = false,
}: {
  title: string;
  content?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}) {
  if (isMobile()) {
    return MobileDialog.confirm({
      title,
      content,
      confirmText,
      cancelText,
      closeOnMaskClick: true,
      className: danger ? "app-dialog app-dialog-danger" : "app-dialog",
    });
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const config = {
      title,
      content,
      okText: confirmText,
      cancelText,
      centered: true,
      mask: { closable: true },
      okButtonProps: danger ? { danger: true } : undefined,
      onOk: () => finish(true),
      onCancel: () => finish(false),
      afterClose: () => finish(false),
    };
    if (modalApi) modalApi.confirm(config);
    else Modal.confirm(config);
  });
}

/** 手机用 antd-mobile 底部提示，电脑用 antd 居中提示。 */
export function alertDialog(content: string, title = "提示") {
  if (isMobile()) {
    return MobileDialog.alert({
      title,
      content,
      confirmText: "知道了",
      closeOnMaskClick: true,
      className: "app-dialog",
    });
  }

  return new Promise<void>((resolve) => {
    const config = {
      title,
      content,
      okText: "知道了",
      centered: true,
      onOk: () => resolve(),
      afterClose: () => resolve(),
    };
    if (modalApi) modalApi.info(config);
    else Modal.info(config);
  });
}
